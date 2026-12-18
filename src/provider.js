/**
 * Bitbucket Cloud implementation of the DeepSeek Harness 0.3.0-rc.3/rc.4 `ForgeProvider`
 * contract, over Bitbucket Cloud REST API 2.0.
 *
 * Required contract methods are implemented; optional methods this MVP does not support are
 * intentionally absent from the class, so the forge registry reports them as unsupported. See
 * the README for the exact implemented / omitted matrix and for snapshot approximations.
 */

import { setTimeout as sleep } from 'node:timers/promises'
import { changeRequestKey, FORGE } from './keys.js'
import { resolveEmail, resolveOptions, resolveToken, SUPPORTED_MERGE_METHODS } from './config.js'
import { BitbucketClient, BitbucketHttpError, sanitizeDiagnostic } from './http.js'
import { preWriteFailure, readFailure, writeFailure } from './failures.js'
import {
  checksOf, concreteMergeStrategy, descriptionFromBitbucket, snapshotFromBitbucket, stateOf, sumDiffstat,
} from './mapping.js'
import {
  checkedRepository, checkedRepositoryParts, encodePath, encodeSegment, isCommit, isObjectName, parseChangeRequestUrl,
  parseRemoteUrl,
} from './urls.js'

/** Most commit statuses one page reads; Bitbucket caps `pagelen` at 100. */
const CHECK_PAGE_SIZE = 100

/** Most diffstat entries one page reads. */
const DIFFSTAT_PAGE_SIZE = 100

/**
 * Fields the snapshot read adds to Bitbucket's default pull request representation. `closed_on`
 * is otherwise omitted from ordinary responses, and destination branch merge strategies are only
 * present when requested.
 */
const SNAPSHOT_FIELDS = '+closed_on,+destination.branch.merge_strategies,+destination.branch.default_merge_strategy'

/** Most pull request list pages `findByHead` walks while filtering out forks. */
const MAX_HEAD_PAGES = 10

/**
 * Run `fn` over `items` with at most `limit` calls in flight, waiting for every started call to
 * settle before rejecting with the first failure.
 */
async function mapLimit(items, limit, fn) {
  if (items.length === 0) return
  let next = 0
  let stopped = false
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!stopped) {
      const index = next
      next += 1
      if (index >= items.length) return
      try {
        await fn(items[index])
      } catch (error) {
        stopped = true
        throw error
      }
    }
  })
  const settled = await Promise.allSettled(workers)
  const failed = settled.find(result => result.status === 'rejected')
  if (failed !== undefined) throw failed.reason
}

/** Return the abort reason when a signal or an error says the caller cancelled; otherwise undefined. */
function abortReason(signal, error) {
  if (error instanceof BitbucketHttpError && error.kind === 'aborted') return signal?.reason ?? error
  if (signal?.aborted) return signal.reason ?? error
  return undefined
}

/** Escape a value for Bitbucket Query Language double-quoted string literals. */
function escapeBql(value) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/** Bitbucket Cloud provider for `ctx.forge`. */
export class BitbucketProvider {
  forge = FORGE
  label = 'Bitbucket'
  changeRequestNoun = 'pull-request'
  /** Configured hosts in lowercase, as the registry compares them without case. */
  hosts
  /**
   * Most change requests one registry polling call reads. Each Bitbucket change request needs
   * several REST reads, so the default batch is smaller than the registry default and tunable.
   */
  snapshotBatchSize

  #options
  #served
  #token
  #email
  #client
  #commitCache
  #diffstatCache

  /**
   * @param {Record<string, any>} [config] - provider options; see `DEFAULT_CONFIG` and the README.
   *   `token`/`tokenEnv` (default `BITBUCKET_TOKEN`) supply credentials; `email`/`emailEnv`
   *   (default `BITBUCKET_EMAIL`) pair with the token in `basic` auth mode. Credentials are never logged.
   */
  constructor(config = {}) {
    const options = resolveOptions(config)
    this.#options = options
    this.hosts = Object.freeze([...options.hosts])
    this.#served = new Set(options.hosts)
    this.#token = resolveToken(config, options.tokenEnv)
    this.#email = resolveEmail(config, options.emailEnv)
    if (options.authMode === 'basic' && this.#email.length === 0) {
      throw new Error('forge-bitbucket: basic auth requires an Atlassian account email (config.email or the emailEnv environment variable, default BITBUCKET_EMAIL)')
    }
    this.#client = new BitbucketClient({
      token: this.#token,
      authMode: options.authMode,
      email: this.#email,
      timeoutMs: options.timeoutMs,
      maxOutputBytes: options.maxOutputBytes,
      apiBaseUrl: options.apiBaseUrl,
    })
    this.#commitCache = new Map()
    this.#diffstatCache = new Map()
    this.snapshotBatchSize = options.snapshotBatchSize
  }

  /** Map a Git remote URL to its Bitbucket Cloud repository, or undefined when this provider does not serve it. */
  repositoryFromRemote(url) {
    const location = parseRemoteUrl(url)
    if (location === undefined || !this.#served.has(location.host)) return undefined
    return { forge: FORGE, ...location }
  }

  /** Map a Bitbucket Cloud pull-request web URL to its reference, or undefined when this provider does not serve it. */
  changeRequestFromUrl(url) {
    const parsed = parseChangeRequestUrl(url)
    if (parsed === undefined || !this.#served.has(parsed.host)) return undefined
    return { repository: { forge: FORGE, host: parsed.host, owner: parsed.owner, name: parsed.name }, number: parsed.number }
  }

  /** Build the canonical Bitbucket Cloud web URL of a pull request. */
  changeRequestUrl(ref) {
    const { host, owner, name } = ref.repository
    return `https://${host}/${encodeSegment(owner)}/${encodeSegment(name)}/pull-requests/${ref.number}`
  }

  /** Build the Bitbucket Cloud web page of a file at a commit. */
  fileUrl(ref, commit, path) {
    const { host, owner, name } = ref.repository
    return `https://${host}/${encodeSegment(owner)}/${encodeSegment(name)}/src/${encodeSegment(commit)}/${encodePath(path)}`
  }

  /**
   * Read polling snapshots for several pull requests. Each pull request is read independently, so
   * one missing or failing pull request does not fail the others of the same batch.
   *
   * @param {readonly { repository: { host: string, owner: string, name: string }, number: number }[]} refs
   * @param {AbortSignal} signal
   * @returns {Promise<Map<string, object>>} results keyed by DSH's canonical change request key.
   */
  async fetch(refs, signal) {
    if (!Array.isArray(refs)) throw new Error('forge-bitbucket: refs must be an array')
    if (signal?.aborted) throw signal.reason ?? new Error('aborted')
    const results = new Map()
    const work = []
    for (const ref of refs) {
      const key = changeRequestKey(ref)
      const failure = this.#hostFailure(ref?.repository?.host)
      if (failure !== undefined) {
        results.set(key, failure)
        continue
      }
      try {
        checkedRepository(ref)
      } catch (error) {
        results.set(key, readFailure(error))
        continue
      }
      work.push(ref)
    }
    await mapLimit(work, this.#options.maxConcurrentRequests, async (ref) => {
      const key = changeRequestKey(ref)
      signal?.throwIfAborted()
      try {
        results.set(key, await this.#readSnapshot(ref, ref.repository, signal, { completeChecks: false }))
      } catch (error) {
        const reason = abortReason(signal, error)
        if (reason !== undefined) throw reason
        results.set(key, readFailure(error))
      }
    })
    return results
  }

  /**
   * Read one pull request's complete check list (within `maxChecksPages` pages) without changing
   * polling state. Bitbucket commit statuses are paginated; the polling preview reads one page.
   *
   * @param {{ repository: { host: string, owner: string, name: string }, number: number }} ref
   * @param {AbortSignal} signal
   * @returns {Promise<object>} a snapshot with every reachable status page, or a `ForgeFailure`.
   */
  async fetchChecks(ref, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return failure
    const repo = checkedRepository(ref)
    try {
      return await this.#readSnapshot(ref, repo, signal, { completeChecks: true })
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return readFailure(error)
    }
  }

  /**
   * Read the description of a pull request. Bitbucket Cloud pull requests have no labels, so
   * `labels` is empty; image addresses are not rewritten, so `images` is empty.
   */
  async readDescription(ref, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return failure
    const repo = checkedRepository(ref)
    try {
      const pr = await this.#readPr(repo, ref.number, signal)
      return descriptionFromBitbucket(pr)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return readFailure(error)
    }
  }

  /**
   * Read the unified patch of a pull request at `headSha`. The patch is read through the diff
   * link the pull request reported, which Bitbucket pins to the source and destination commits,
   * so it describes the head that `headSha` names. Returns `stale` when the current head is
   * another commit. `base` is accepted for contract symmetry but not used; the pinned link
   * already carries the destination commit.
   */
  async diff(ref, headSha, signal, base) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return failure
    const repo = checkedRepository(ref)
    if (!isCommit(headSha)) throw new Error(`forge-bitbucket: invalid head commit ${JSON.stringify(headSha)}`)
    if (base !== undefined && !isCommit(base)) throw new Error(`forge-bitbucket: invalid base commit ${JSON.stringify(base)}`)
    try {
      const pr = await this.#readPr(repo, ref.number, signal)
      const actual = await this.#resolveHead(repo, pr, signal)
      if (actual.toLowerCase() !== headSha.toLowerCase()) {
        return { code: 'stale', message: `the pull request head moved from ${headSha} to ${actual}` }
      }
      const link = pr.links?.diff?.href
      const response = typeof link === 'string' && link.length > 0
        ? await this.#client.request('GET', undefined, { link, signal, expectJson: false, accept: 'text/plain' })
        : await this.#client.request('GET', `${this.#apiRepo(repo)}/pullrequests/${ref.number}/diff`, {
          signal, expectJson: false, accept: 'text/plain',
        })
      return response.text
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return readFailure(error)
    }
  }

  /**
   * Read one file at a commit through Bitbucket's source endpoint. A metadata request first
   * tells a file from a directory and reports its size; the raw file is then fetched with the
   * size budget. A directory resolves to `not-found`; content over `maxFileBytes` resolves to
   * `too-large`.
   */
  async fileText(ref, commit, path, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return failure
    const repo = checkedRepository(ref)
    if (!isCommit(commit)) throw new Error(`forge-bitbucket: invalid commit ${JSON.stringify(commit)}`)
    let encoded
    try {
      encoded = encodePath(path)
    } catch (error) {
      return { code: 'not-found', message: error instanceof Error ? error.message : String(error) }
    }
    try {
      const filePath = `${this.#apiRepo(repo)}/src/${encodeSegment(commit)}/${encoded}`
      const { data: meta } = await this.#client.request('GET', filePath, { query: { format: 'meta' }, signal })
      if (meta === null || typeof meta !== 'object' || Array.isArray(meta)) {
        throw new Error('unexpected Bitbucket response: file metadata is not an object')
      }
      if (meta.type !== 'commit_file') {
        const type = typeof meta.type === 'string' ? meta.type : 'unknown type'
        return { code: 'not-found', message: `Bitbucket path ${JSON.stringify(path)} is a ${type}, not a file` }
      }
      if (Number.isFinite(meta.size) && meta.size > this.#options.maxFileBytes) {
        return { code: 'too-large', message: `file ${JSON.stringify(path)} exceeds the ${this.#options.maxFileBytes}-byte limit` }
      }
      const { text } = await this.#client.request('GET', filePath, {
        signal, expectJson: false, accept: '*/*', maxBytes: this.#options.maxFileBytes,
      })
      return text
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return readFailure(error)
    }
  }

  /**
   * Find open pull requests whose head is `branch` in `repository`, excluding the default branch
   * and pull requests from forks. Bitbucket's query language filters by source branch on the
   * server; results are checked against `source.branch.name` and `source.repository.full_name`.
   */
  async findByHead(repository, branch, signal) {
    const hostFailure = this.#hostFailure(repository?.host)
    if (hostFailure !== undefined) throw new Error(hostFailure.message)
    const repo = checkedRepositoryParts(repository)
    if (typeof branch !== 'string' || branch.trim().length === 0) throw new Error('forge-bitbucket: branch must be a non-empty string')
    try {
      const { data: repoData } = await this.#client.request('GET', this.#apiRepo(repo), { signal })
      if (repoData === null || typeof repoData !== 'object' || Array.isArray(repoData)) {
        throw new Error('unexpected Bitbucket response: repository is not an object')
      }
      if (repoData.mainbranch?.name === branch) return []
      const limit = this.#options.maxHeadResults
      const expectedRepo = `${repo.owner}/${repo.name}`.toLowerCase()
      const query = {
        state: 'OPEN',
        q: `source.branch.name="${escapeBql(branch)}"`,
        pagelen: 50,
      }
      let page = await this.#client.request('GET', `${this.#apiRepo(repo)}/pullrequests`, { query, signal })
      const refs = []
      for (let pages = 1; ; pages += 1) {
        if (page.data === null || typeof page.data !== 'object' || !Array.isArray(page.data.values)) {
          throw new Error('unexpected Bitbucket response: pull request list is not a paginated list')
        }
        for (const pr of page.data.values) {
          if (pr === null || typeof pr !== 'object') continue
          if (typeof pr.state === 'string' && pr.state !== 'OPEN') continue
          if (pr.source?.branch?.name !== branch) continue
          const sourceRepo = typeof pr.source?.repository?.full_name === 'string'
            ? pr.source.repository.full_name.toLowerCase()
            : undefined
          if (sourceRepo !== undefined && sourceRepo !== expectedRepo) continue // exclude forks
          const number = Number(pr.id)
          if (!Number.isSafeInteger(number) || number <= 0) continue
          refs.push({ repository: { forge: FORGE, host: repo.host.toLowerCase(), owner: repo.owner, name: repo.name }, number })
          if (refs.length >= limit) break
        }
        const next = typeof page.data.next === 'string' && page.data.next.length > 0 ? page.data.next : undefined
        if (refs.length >= limit || next === undefined || pages >= MAX_HEAD_PAGES) break
        page = await this.#client.request('GET', undefined, { link: next, signal })
      }
      return refs
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      throw new Error(readFailure(error).message)
    }
  }

  /**
   * Report whether Bitbucket Cloud is reachable with current credentials. Without a token the
   * provider still reads public repositories, but readiness reports `unauthenticated` because
   * writes and private reads need one. With a token it probes `GET /user`, which requires the
   * `account` OAuth scope or the `read:user:bitbucket` API token scope.
   */
  async readiness(host, signal) {
    const failure = this.#hostFailure(host)
    if (failure !== undefined) return { state: 'unavailable', message: failure.message, signIn: null }
    if (this.#token.length === 0) {
      return {
        state: 'unauthenticated',
        message: 'No Bitbucket access token is configured; set config.token or the tokenEnv environment variable (default BITBUCKET_TOKEN).',
        signIn: null,
      }
    }
    try {
      const { data } = await this.#client.request('GET', '/user', { signal })
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        return { state: 'unavailable', message: 'unexpected Bitbucket response to the readiness probe', signIn: null }
      }
      const named = ['uuid', 'account_id', 'display_name', 'nickname', 'username'].some(field => typeof data[field] === 'string')
      if (!named) return { state: 'unavailable', message: 'unexpected Bitbucket response to the readiness probe', signIn: null }
      return { state: 'ready', message: null, signIn: null }
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      if (error instanceof BitbucketHttpError && !error.rateLimited && (error.status === 401 || error.status === 403)) {
        return { state: 'unauthenticated', message: error.message, signIn: null }
      }
      const mapped = readFailure(error)
      return { state: mapped.code === 'unauthenticated' ? 'unauthenticated' : 'unavailable', message: mapped.message, signIn: null }
    }
  }

  /**
   * Mark a draft pull request ready for review by clearing Bitbucket's `draft` flag
   * (`PUT /repositories/{workspace}/{repo_slug}/pullrequests/{id}` with `{"draft": false}`).
   * A pull request that is already not a draft resolves to undefined without a write.
   */
  async markReady(ref, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return { code: 'failed', message: failure.message }
    const repo = checkedRepository(ref)
    if (this.#token.length === 0) return { code: 'unauthenticated', message: 'No Bitbucket access token is configured' }
    let pr
    try {
      pr = await this.#readPr(repo, ref.number, signal)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return preWriteFailure(error)
    }
    if (pr.state !== 'OPEN') return { code: 'failed', message: `the pull request is ${String(pr.state ?? 'unknown')}, not open` }
    if (pr.draft === false) return undefined
    if (pr.draft !== true) return { code: 'failed', message: 'unexpected Bitbucket response: pull request draft flag is missing' }
    try {
      const { data } = await this.#client.request('PUT', `${this.#apiRepo(repo)}/pullrequests/${ref.number}`, {
        json: { draft: false }, signal,
      })
      if (data !== null && typeof data === 'object' && data.draft === true) {
        return { code: 'failed', message: 'Bitbucket answered the draft update but still reports the pull request as a draft' }
      }
      return undefined
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return writeFailure(error)
    }
  }

  /**
   * Merge a pull request while its head is still `request.headSha`.
   *
   * Bitbucket's merge endpoint has no expected-head parameter. This provider resolves the head
   * before merging, picks the concrete strategy from the destination branch's accepted
   * strategies, and re-reads the pull request after a refusal, ambiguous write, or asynchronous
   * acceptance, so a head that moved is reported as `stale`. A push that lands between the
   * pre-check and Bitbucket's merge can still be merged by the host (documented limitation).
   * A 202 merge task is polled through its Location link while the outcome is pending.
   */
  async merge(ref, request, signal) {
    const failure = this.#hostFailure(ref?.repository?.host)
    if (failure !== undefined) return { code: 'failed', message: failure.message }
    const repo = checkedRepository(ref)
    const method = request?.method
    if (!SUPPORTED_MERGE_METHODS.includes(method)) {
      return { code: 'failed', message: `Bitbucket does not support merge method ${JSON.stringify(method)}` }
    }
    if (!this.#options.mergeMethods.includes(method)) {
      return { code: 'failed', message: `Bitbucket merge method ${JSON.stringify(method)} is not enabled by this provider's configuration` }
    }
    const headSha = request?.headSha
    if (!isCommit(headSha)) throw new Error(`forge-bitbucket: invalid head commit ${JSON.stringify(headSha)}`)
    if (this.#token.length === 0) return { code: 'unauthenticated', message: 'No Bitbucket access token is configured' }

    let pr
    let beforeHead
    try {
      pr = await this.#readPr(repo, ref.number, signal, { fields: true })
      beforeHead = await this.#resolveHead(repo, pr, signal)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return preWriteFailure(error)
    }
    if (pr.state === 'MERGED') {
      if (beforeHead.toLowerCase() === headSha.toLowerCase()) return undefined
      return { code: 'stale', message: `the pull request is already merged at ${beforeHead}, not ${headSha}` }
    }
    if (pr.state !== 'OPEN') return { code: 'failed', message: `the pull request is ${String(pr.state ?? 'unknown')}, not open` }
    if (beforeHead.toLowerCase() !== headSha.toLowerCase()) {
      return { code: 'stale', message: `the pull request head moved from ${headSha} to ${beforeHead}` }
    }
    const strategy = concreteMergeStrategy(method, pr.destination?.branch)
    if (strategy === null) {
      return { code: 'failed', message: `the destination branch does not accept a merge strategy for ${JSON.stringify(method)}` }
    }

    let response
    try {
      response = await this.#client.request('POST', `${this.#apiRepo(repo)}/pullrequests/${ref.number}/merge`, {
        json: { type: 'pullrequest_merge_parameters', merge_strategy: strategy },
        signal, expectJson: false,
      })
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return await this.#reconcileMerge(repo, ref, headSha, error, signal)
    }

    if (response.status === 202) {
      const location = response.headers.get('location')
      if (location !== null && location.length > 0) return await this.#awaitMergeTask(location, signal)
      return await this.#confirmMerge(repo, ref, headSha, signal, {
        code: 'unknown', message: 'Bitbucket accepted the merge asynchronously but named no task to confirm it',
      })
    }
    if (response.data !== null && typeof response.data === 'object' && response.data.state === 'MERGED') return undefined
    return await this.#confirmMerge(repo, ref, headSha, signal, {
      code: 'unknown', message: 'Bitbucket accepted the merge but did not confirm that the pull request merged',
    })
  }

  // ---------------------------------------------------------------------------------------------
  // Internal reads
  // ---------------------------------------------------------------------------------------------

  /** API path of one repository. */
  #apiRepo(repo) {
    return `/repositories/${encodeSegment(repo.owner)}/${encodeSegment(repo.name)}`
  }

  /** Whether a host is one this provider serves. */
  #hostFailure(host) {
    if (typeof host !== 'string' || !this.#served.has(host.toLowerCase())) {
      return { code: 'unavailable', message: `forge-bitbucket: host ${JSON.stringify(host)} is not configured` }
    }
    return undefined
  }

  /** Read one pull request's detail payload. */
  async #readPr(repo, number, signal, { fields = false } = {}) {
    const { data } = await this.#client.request('GET', `${this.#apiRepo(repo)}/pullrequests/${number}`, {
      query: fields ? { fields: SNAPSHOT_FIELDS } : {}, signal,
    })
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('unexpected Bitbucket response: pull request is not an object')
    }
    if (data.id !== undefined && Number(data.id) !== number) {
      throw new Error(`unexpected Bitbucket response: pull request number ${data.id} does not match requested ${number}`)
    }
    return data
  }

  /** Resolve the pull request's abbreviated source commit hash to a full object name. */
  async #resolveHead(repo, pr, signal) {
    const reported = pr?.source?.commit?.hash
    if (!isObjectName(reported)) {
      throw new Error('unexpected Bitbucket response: pull request source commit hash is missing or not an object name')
    }
    if (isCommit(reported)) return reported.toLowerCase()
    return await this.#resolveCommit(repo, reported, signal)
  }

  /** Resolve an abbreviated commit hash through Bitbucket's commit endpoint, with an LRU cache. */
  async #resolveCommit(repo, abbreviated, signal) {
    const key = `${repo.host.toLowerCase()}/${repo.owner.toLowerCase()}/${repo.name.toLowerCase()}@${abbreviated.toLowerCase()}`
    const cached = this.#commitCache.get(key)
    if (cached !== undefined) {
      this.#commitCache.delete(key)
      this.#commitCache.set(key, cached)
      return cached
    }
    const { data } = await this.#client.request('GET', `${this.#apiRepo(repo)}/commit/${encodeSegment(abbreviated)}`, { signal })
    const full = data?.hash
    if (!isCommit(full)) throw new Error('unexpected Bitbucket response: commit lookup did not return a full object name')
    if (!full.toLowerCase().startsWith(abbreviated.toLowerCase())) {
      throw new Error('unexpected Bitbucket response: commit lookup returned a different commit')
    }
    this.#commitCache.set(key, full.toLowerCase())
    while (this.#commitCache.size > this.#options.maxCachedCommits) {
      const oldest = this.#commitCache.keys().next().value
      if (oldest === undefined) break
      this.#commitCache.delete(oldest)
    }
    return full.toLowerCase()
  }

  /**
   * Read commit statuses for a head commit. In polling mode one page of up to 100 statuses is
   * read and any further page marks the list truncated; `fetchChecks` follows pages up to
   * `maxChecksPages`.
   */
  async #readChecks(repo, headSha, signal, complete) {
    const path = `${this.#apiRepo(repo)}/commit/${encodeSegment(headSha)}/statuses`
    const collected = []
    let next
    let total
    let page = 0
    for (;;) {
      page += 1
      const response = page === 1
        ? await this.#client.request('GET', path, { query: { pagelen: CHECK_PAGE_SIZE }, signal })
        : await this.#client.request('GET', undefined, { link: next, signal })
      const data = response.data
      if (data === null || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.values)) {
        throw new Error('unexpected Bitbucket response: commit statuses are not a paginated list')
      }
      for (const status of data.values) {
        if (status !== null && typeof status === 'object' && !Array.isArray(status)) collected.push(status)
      }
      if (Number.isSafeInteger(data.size) && data.size >= 0) total = data.size
      next = typeof data.next === 'string' && data.next.length > 0 ? data.next : undefined
      if (!complete || next === undefined || page >= this.#options.maxChecksPages) break
    }
    const more = next !== undefined || (total !== undefined && total > collected.length)
    const mapped = checksOf(collected)
    return { checks: mapped.checks, checksRollup: mapped.checksRollup, checksTruncated: more }
  }

  /**
   * Read and sum the pull request's diffstat, following Bitbucket's pagination links. The sum is
   * cached by head commit, since the files of one head do not change; a new head is read again.
   */
  async #readStats(repo, number, pr, headSha, signal) {
    const cacheKey = `${repo.host.toLowerCase()}/${repo.owner.toLowerCase()}/${repo.name.toLowerCase()}#${number}@${headSha.toLowerCase()}`
    const cached = this.#diffstatCache.get(cacheKey)
    if (cached !== undefined) {
      this.#diffstatCache.delete(cacheKey)
      this.#diffstatCache.set(cacheKey, cached)
      return cached
    }
    const link = pr.links?.diffstat?.href
    let page = typeof link === 'string' && link.length > 0
      ? await this.#client.request('GET', undefined, { link, query: { pagelen: DIFFSTAT_PAGE_SIZE }, signal })
      : await this.#client.request('GET', `${this.#apiRepo(repo)}/pullrequests/${number}/diffstat`, {
        query: { pagelen: DIFFSTAT_PAGE_SIZE }, signal,
      })
    const collected = []
    for (let pages = 1; ; pages += 1) {
      const data = page.data
      if (data === null || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.values)) {
        throw new Error('unexpected Bitbucket response: diffstat is not a paginated list')
      }
      collected.push(...data.values)
      const next = typeof data.next === 'string' && data.next.length > 0 ? data.next : undefined
      if (next === undefined) break
      if (pages >= this.#options.maxDiffstatPages) {
        throw new BitbucketHttpError(`Bitbucket diffstat exceeded ${this.#options.maxDiffstatPages} pages`, { kind: 'too-large' })
      }
      page = await this.#client.request('GET', undefined, { link: next, signal })
    }
    const stats = sumDiffstat(collected)
    this.#diffstatCache.set(cacheKey, stats)
    while (this.#diffstatCache.size > this.#options.maxCachedCommits) {
      const oldest = this.#diffstatCache.keys().next().value
      if (oldest === undefined) break
      this.#diffstatCache.delete(oldest)
    }
    return stats
  }

  /**
   * Read Bitbucket's mergeability checks and derive mergeability and mergeReady. The endpoint
   * simulates the merge endpoint's checks for the signed-in user. Failure to read it (for
   * example when a token lacks a required scope or the repository uses an older API surface) is
   * not fatal to a snapshot: mergeability becomes `unknown` and mergeReady false.
   */
  async #readMergeState(repo, number, signal) {
    try {
      const { data } = await this.#client.request('GET', `${this.#apiRepo(repo)}/pullrequests/${number}/mergeability/checks`, { signal })
      if (data === null || typeof data !== 'object' || !Array.isArray(data.values)) {
        throw new Error('unexpected Bitbucket response: mergeability checks are not an array')
      }
      const values = data.values.filter(value => value !== null && typeof value === 'object')
      const git = values.find(value => value.type === 'git_mergeability_check')
      let mergeability = 'unknown'
      if (git !== undefined) {
        if (git.status === 'PASSED' && git.reason === 'clean') mergeability = 'mergeable'
        else if (git.status === 'FAILED' || git.reason === 'conflicts' || git.reason === 'merge_impossible') mergeability = 'conflicting'
      }
      const blocking = values.some(value => value.blocking === true)
      const mergeReady = mergeability === 'mergeable' && git?.status === 'PASSED' && values.length > 0 && !blocking
      return { mergeability, mergeReady }
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return { mergeability: 'unknown', mergeReady: false }
    }
  }

  /** Read every piece of a snapshot for one pull request. */
  async #readSnapshot(ref, repo, signal, { completeChecks }) {
    const pr = await this.#readPr(repo, ref.number, signal, { fields: true })
    const state = stateOf(pr)
    const headSha = await this.#resolveHead(repo, pr, signal)
    const [checksData, stats, mergeState] = await Promise.all([
      this.#readChecks(repo, headSha, signal, completeChecks),
      this.#readStats(repo, ref.number, pr, headSha, signal),
      state === 'open'
        ? this.#readMergeState(repo, ref.number, signal)
        : Promise.resolve({ mergeability: 'unknown', mergeReady: false }),
    ])
    return snapshotFromBitbucket({
      ref,
      pr,
      headSha,
      state,
      checksData,
      stats,
      mergeState,
      options: { mergeMethods: this.#options.mergeMethods, maxReviewers: this.#options.maxReviewers },
    })
  }

  /**
   * Reconcile a refused or ambiguous merge write by reading the pull request again. A merged
   * pull request at the confirmed head succeeds; a moved head or a merge at another head is
   * `stale`; otherwise the original write failure is returned.
   */
  async #reconcileMerge(repo, ref, headSha, error, signal) {
    let pr
    try {
      pr = await this.#readPr(repo, ref.number, signal)
    } catch (readError) {
      const reason = abortReason(signal, readError)
      if (reason !== undefined) throw reason
      return writeFailure(error)
    }
    let actualHead
    try {
      actualHead = await this.#resolveHead(repo, pr, signal)
    } catch (readError) {
      const reason = abortReason(signal, readError)
      if (reason !== undefined) throw reason
      return writeFailure(error)
    }
    if (pr.state === 'MERGED') {
      if (actualHead.toLowerCase() === headSha.toLowerCase()) return undefined
      return { code: 'stale', message: `the pull request merged at ${actualHead}, not ${headSha}` }
    }
    if (actualHead.toLowerCase() !== headSha.toLowerCase()) {
      return { code: 'stale', message: `the pull request head moved from ${headSha} to ${actualHead}` }
    }
    return writeFailure(error)
  }

  /**
   * Confirm an accepted merge with a read, used for a 200 that did not name a merged pull request
   * and a 202 with no task link. Returns the fallback failure while the pull request is still
   * open at the confirmed head.
   */
  async #confirmMerge(repo, ref, headSha, signal, fallback) {
    let pr
    try {
      pr = await this.#readPr(repo, ref.number, signal)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return fallback
    }
    let actualHead
    try {
      actualHead = await this.#resolveHead(repo, pr, signal)
    } catch (error) {
      const reason = abortReason(signal, error)
      if (reason !== undefined) throw reason
      return fallback
    }
    if (pr.state === 'MERGED') {
      if (actualHead.toLowerCase() === headSha.toLowerCase()) return undefined
      return { code: 'stale', message: `the pull request merged at ${actualHead}, not ${headSha}` }
    }
    if (actualHead.toLowerCase() !== headSha.toLowerCase()) {
      return { code: 'stale', message: `the pull request head moved from ${headSha} to ${actualHead}` }
    }
    return fallback
  }

  /**
   * Poll a 202 merge task's Location link until a SUCCESS task status, the polling deadline, or
   * an unreadable task status. A pending task after the deadline resolves to an `unknown`
   * action failure, since the merge was accepted and may still complete.
   */
  async #awaitMergeTask(location, signal) {
    const deadline = Date.now() + this.#options.maxMergePollMs
    for (;;) {
      let data
      try {
        const response = await this.#client.request('GET', undefined, { link: location, signal })
        data = response.data
      } catch (error) {
        const reason = abortReason(signal, error)
        if (reason !== undefined) throw reason
        const message = sanitizeDiagnostic(error instanceof Error ? error.message : String(error), [])
        return { code: 'unknown', message: `the merge was accepted but its task status could not be read: ${message}` }
      }
      if (data !== null && typeof data === 'object') {
        const status = typeof data.task_status === 'string' ? data.task_status.toUpperCase() : ''
        if (status === 'SUCCESS') return undefined
        if (data.error !== null && typeof data.error === 'object' && typeof data.error.message === 'string') {
          const message = sanitizeDiagnostic(data.error.message, [])
          return { code: 'unknown', message: `the merge task reported an error: ${message}` }
        }
      }
      if (Date.now() >= deadline) {
        return {
          code: 'unknown',
          message: `the merge was accepted but is still pending after ${this.#options.maxMergePollMs}ms (it may be queued or still running)`,
        }
      }
      try {
        await sleep(this.#options.mergePollIntervalMs, undefined, { signal })
      } catch {
        if (signal?.aborted) throw signal.reason ?? new Error('aborted')
      }
    }
  }
}
