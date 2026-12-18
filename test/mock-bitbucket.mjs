/**
 * Loopback mock of the subset of Bitbucket Cloud REST API 2.0 this provider uses.
 *
 * No test reaches bitbucket.org or api.bitbucket.org: every request goes to 127.0.0.1 on an
 * ephemeral port. The mock records a credential-free request log, validates the configured
 * credential for writes and `/user`, and can inject failures, delays, merge races, and async
 * merge tasks.
 */

import { createServer } from 'node:http'
import { createFixtures, EMAIL, SHAS, short, TOKEN } from './fixtures.mjs'

/** Sleep without keeping the process alive beyond the requested duration. */
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Decode one URL path segment, tolerating malformed input. */
function decodeSegment(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Parse a request body as JSON or form data. */
function parseBody(text, contentType) {
  if (typeof text !== 'string' || text.length === 0) return {}
  if (typeof contentType === 'string' && /json/i.test(contentType)) {
    try {
      const value = JSON.parse(text)
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
    } catch {
      return {}
    }
  }
  return Object.fromEntries(new URLSearchParams(text).entries())
}

/** A Bitbucket error envelope. */
function errorBody(message) {
  return { type: 'error', error: { message } }
}

/** Clamp a parsed pagelen. */
function pageLength(value, max, fallback) {
  const parsed = Number.parseInt(value ?? '', 10)
  return Number.isFinite(parsed) ? Math.min(max, Math.max(1, parsed)) : fallback
}

/** Write one HTTP response. */
function send(res, status, body, headers = {}) {
  if (res.writableEnded || res.destroyed) return
  let payload
  const responseHeaders = {
    'X-RateLimit-Limit': '1000',
    'X-RateLimit-Remaining': '999',
    ...headers,
  }
  if (typeof body === 'string') {
    payload = body
    if (!('Content-Type' in responseHeaders)) responseHeaders['Content-Type'] = 'text/plain; charset=utf-8'
  } else {
    payload = JSON.stringify(body ?? null)
    if (!('Content-Type' in responseHeaders)) responseHeaders['Content-Type'] = 'application/json; charset=utf-8'
  }
  try {
    res.writeHead(status, responseHeaders)
    res.end(payload)
  } catch {
    // The client may have aborted while a delayed response was pending.
  }
}

/** Whether a failure/delay matcher matches an API path. */
function matches(pattern, path) {
  return pattern instanceof RegExp ? pattern.test(path) : String(pattern) === path || path.includes(String(pattern))
}

export class MockBitbucketServer {
  /**
   * @param {{ token?: string, email?: string, fixtures?: ReturnType<typeof createFixtures>, host?: string }} [options]
   */
  constructor({ token = TOKEN, email = EMAIL, fixtures = createFixtures(), host = '127.0.0.1' } = {}) {
    this.token = token
    this.email = email
    this.host = host
    this.fixtures = structuredClone(fixtures)
    this.repos = this.fixtures.repos
    this.pullRequestsByRepo = this.fixtures.pullRequests
    this.commits = this.fixtures.commits
    this.statuses = this.fixtures.statuses
    this.diffstats = this.fixtures.diffstats
    this.diffs = this.fixtures.diffs
    this.contents = this.fixtures.contents
    this.mergeability = this.fixtures.mergeability
    this.user = this.fixtures.user
    this.pullRequests = new Map()
    for (const [repo, list] of Object.entries(this.pullRequestsByRepo)) {
      for (const pr of list) this.pullRequests.set(`${repo}#${pr.id}`, pr)
    }
    /** Credential-free request log: method, API path, query, body, status, auth mode. */
    this.requests = []
    this.failures = []
    this.delays = []
    /** How `POST /pullrequests/{id}/merge` answers. */
    this.mergeBehavior = 'merge'
    /** Pending async merge task, when `mergeBehavior` is `async`. */
    this.asyncTask = undefined
    this.taskPolls = 0
    this.server = undefined
    this.port = undefined
    this.baseUrl = undefined
    this.apiBaseUrl = undefined
  }

  /** Start the server on an ephemeral loopback port. */
  async start() {
    this.server = createServer((req, res) => {
      this.#handle(req, res).catch(() => {
        send(res, 500, errorBody('mock failure'))
      })
    })
    await new Promise((resolve, reject) => {
      this.server.once('error', reject)
      this.server.listen(0, this.host, () => {
        this.server.off('error', reject)
        resolve()
      })
    })
    const address = this.server.address()
    this.port = typeof address === 'object' && address !== null ? address.port : 0
    this.baseUrl = `http://${this.host}:${this.port}`
    this.apiBaseUrl = `${this.baseUrl}/2.0`
    return this
  }

  /** Stop the server and destroy any lingering connections. */
  async close() {
    if (this.server === undefined) return
    const server = this.server
    this.server = undefined
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(() => resolve()))
  }

  /** Look up a mutable pull request fixture. */
  pr(repo, number) {
    return this.pullRequests.get(`${repo}#${number}`)
  }

  /** Look up a fixture commit by full hash. */
  commit(repo, hash) {
    return this.commits[repo]?.[hash]
  }

  /** Inject one failure response for the next matching request. */
  failNext(method, path, response) {
    this.failures.push({ method: method.toUpperCase(), path, response, once: response.once !== false })
  }

  /** Delay the next matching request by `ms` milliseconds. */
  delayNext(method, path, ms) {
    this.delays.push({ method: method.toUpperCase(), path, ms, once: true })
  }

  /** Requests matching `method` and `path` (RegExp or substring). */
  requestsFor(method, path) {
    return this.requests.filter(entry => entry.method === method.toUpperCase() && matches(path, entry.path))
  }

  #takeFailure(method, path) {
    const index = this.failures.findIndex(entry => entry.method === method && matches(entry.path, path))
    if (index === -1) return undefined
    const entry = this.failures[index]
    if (entry.once) this.failures.splice(index, 1)
    return entry.response
  }

  #takeDelay(method, path) {
    const index = this.delays.findIndex(entry => entry.method === method && matches(entry.path, path))
    if (index === -1) return 0
    const entry = this.delays[index]
    this.delays.splice(index, 1)
    return entry.ms
  }

  #auth(req) {
    const header = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : ''
    if (header.length === 0) return { mode: 'none', valid: false }
    if (/^bearer\s+/i.test(header)) {
      const token = header.replace(/^bearer\s+/i, '').trim()
      return { mode: 'bearer', valid: token === this.token }
    }
    if (/^basic\s+/i.test(header)) {
      const raw = Buffer.from(header.replace(/^basic\s+/i, '').trim(), 'base64').toString('utf8')
      const colon = raw.indexOf(':')
      const email = colon === -1 ? raw : raw.slice(0, colon)
      const token = colon === -1 ? '' : raw.slice(colon + 1)
      return { mode: 'basic', valid: email === this.email && token === this.token }
    }
    return { mode: 'unknown', valid: false }
  }

  /** Resolve a full or abbreviated commit hash to a full hash in one repository. */
  #resolveCommit(repoKey, ref) {
    const commits = this.commits[repoKey] ?? {}
    const lower = String(ref).toLowerCase()
    if (Object.prototype.hasOwnProperty.call(commits, lower)) return lower
    return Object.keys(commits).find(hash => hash.toLowerCase().startsWith(lower))?.toLowerCase()
  }

  /** Build the pull request payload, adding links and stripping fields Bitbucket only includes on request. */
  #prPayload(repoKey, pr, fieldsParam, { list = false } = {}) {
    const payload = structuredClone(pr)
    payload.links = {
      ...(payload.links ?? {}),
      self: { href: `${this.baseUrl}/2.0/repositories/${repoKey}/pullrequests/${pr.id}` },
      diff: { href: `${this.baseUrl}/2.0/repositories/${repoKey}/diff/${pr.id}?from_pullrequest_id=${pr.id}&topic=true` },
      diffstat: { href: `${this.baseUrl}/2.0/repositories/${repoKey}/diffstat/${pr.id}?from_pullrequest_id=${pr.id}&topic=true` },
      mergeability_checks: { href: `${this.baseUrl}/2.0/repositories/${repoKey}/pullrequests/${pr.id}/mergeability/checks` },
    }
    const fields = String(fieldsParam ?? '')
    if (!fields.includes('+closed_on')) delete payload.closed_on
    if (!fields.includes('+destination.branch.merge_strategies')) delete payload.destination?.branch?.merge_strategies
    if (!fields.includes('+destination.branch.default_merge_strategy')) delete payload.destination?.branch?.default_merge_strategy
    if (list) {
      delete payload.participants
      delete payload.reviewers
    }
    return payload
  }

  /** Build the absolute next-page link for a paginated response. */
  #nextLink(url, apiPath, page) {
    const params = new URLSearchParams(url.searchParams)
    params.set('page', String(page))
    return `${this.baseUrl}/2.0${apiPath}?${params.toString()}`
  }

  /** Mark a pull request merged with fixed timestamps. */
  #markMerged(pr) {
    pr.state = 'MERGED'
    pr.merge_commit = { type: 'commit', hash: short(SHAS.merge) }
    pr.closed_on = pr.closed_on ?? '2026-12-15T12:00:00.000000+00:00'
    pr.updated_on = pr.closed_on
  }

  async #handle(req, res) {
    res.on('error', () => {})
    const url = new URL(req.url, `http://${this.host}`)
    const apiPath = url.pathname.startsWith('/2.0') ? url.pathname.slice('/2.0'.length) || '/' : undefined
    const query = Object.fromEntries(url.searchParams.entries())
    let rawBody = ''
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      for await (const chunk of req) rawBody += chunk
    }
    const body = parseBody(rawBody, req.headers['content-type'])
    const auth = this.#auth(req)
    const method = req.method ?? 'GET'
    const path = apiPath ?? url.pathname
    const record = (status) => {
      this.requests.push({
        method,
        path,
        query,
        body,
        status,
        auth: auth.mode === 'none' ? 'none' : auth.valid ? auth.mode : `${auth.mode}-invalid`,
      })
    }
    const reply = (status, payload, headers = {}) => {
      record(status)
      send(res, status, payload, headers)
    }

    const delay = this.#takeDelay(method, path)
    if (delay > 0) await sleep(delay)

    if (apiPath === undefined) {
      reply(404, errorBody('Not Found'))
      return
    }
    if (auth.mode !== 'none' && !auth.valid) {
      reply(401, errorBody('Bitbucket credentials were rejected'))
      return
    }
    const injected = this.#takeFailure(method, path)
    if (injected !== undefined) {
      reply(injected.status, injected.body ?? errorBody('injected failure'), injected.headers ?? {})
      return
    }

    // GET /user
    if (method === 'GET' && apiPath === '/user') {
      if (auth.mode === 'none') {
        reply(401, errorBody('Authentication required'))
        return
      }
      reply(200, this.user)
      return
    }

    // GET /repositories/{workspace}/{repo_slug}
    let match = /^\/repositories\/([^/]+)\/([^/]+)$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const repo = this.repos[repoKey]
      if (repo === undefined) {
        reply(404, errorBody('Repository not found'))
        return
      }
      reply(200, repo)
      return
    }

    // GET /repositories/{workspace}/{repo_slug}/commit/{commit}
    match = /^\/repositories\/([^/]+)\/([^/]+)\/commit\/([^/]+)$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const full = this.#resolveCommit(repoKey, decodeSegment(match[3]))
      const commit = full === undefined ? undefined : this.commits[repoKey]?.[full]
      if (commit === undefined) {
        reply(404, errorBody('Commit not found'))
        return
      }
      reply(200, commit)
      return
    }

    // GET /repositories/{workspace}/{repo_slug}/commit/{commit}/statuses
    match = /^\/repositories\/([^/]+)\/([^/]+)\/commit\/([^/]+)\/statuses$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const full = this.#resolveCommit(repoKey, decodeSegment(match[3]))
      if (full === undefined) {
        reply(404, errorBody('Commit not found'))
        return
      }
      const all = this.statuses[`${repoKey}#${full}`] ?? []
      const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1)
      const perPage = pageLength(query.pagelen, 100, 10)
      const start = (page - 1) * perPage
      const response = {
        values: all.slice(start, start + perPage),
        page,
        pagelen: perPage,
        size: all.length,
      }
      if (start + perPage < all.length) response.next = this.#nextLink(url, apiPath, page + 1)
      reply(200, response)
      return
    }

    // GET /repositories/{workspace}/{repo_slug}/pullrequests
    match = /^\/repositories\/([^/]+)\/([^/]+)\/pullrequests$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const list = this.pullRequestsByRepo[repoKey]
      if (list === undefined) {
        reply(404, errorBody('Repository not found'))
        return
      }
      const states = url.searchParams.getAll('state').map(state => state.toUpperCase())
      let branchFilter
      if (typeof query.q === 'string') {
        const branch = /source\.branch\.name\s*=\s*"((?:[^"\\]|\\.)*)"/.exec(query.q)
        if (branch !== null) branchFilter = branch[1].replace(/\\(.)/g, '$1')
      }
      const filtered = list.filter(pr => {
        if (states.length > 0 ? !states.includes(String(pr.state).toUpperCase()) : pr.state !== 'OPEN') return false
        if (branchFilter !== undefined && pr.source?.branch?.name !== branchFilter) return false
        return true
      })
      const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1)
      const perPage = pageLength(query.pagelen, 50, 10)
      const start = (page - 1) * perPage
      const response = {
        values: filtered.slice(start, start + perPage).map(pr => this.#prPayload(repoKey, pr, query.fields ?? '', { list: true })),
        page,
        pagelen: perPage,
        size: filtered.length,
      }
      if (start + perPage < filtered.length) response.next = this.#nextLink(url, apiPath, page + 1)
      reply(200, response)
      return
    }

    // Pull request task status: /pullrequests/{id}/merge/task-status/{task_id}
    match = /^\/repositories\/([^/]+)\/([^/]+)\/pullrequests\/(\d+)\/merge\/task-status\/([^/]+)$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const number = Number(match[3])
      const taskId = decodeSegment(match[4])
      const task = this.asyncTask
      if (task === undefined || task.taskId !== taskId || task.repoKey !== repoKey || task.number !== number) {
        reply(404, errorBody('Merge task not found'))
        return
      }
      this.taskPolls += 1
      task.polls += 1
      const pr = this.pullRequests.get(`${repoKey}#${number}`)
      if (task.polls < 2) {
        reply(200, {
          task_status: 'PENDING',
          links: { self: { href: `${this.baseUrl}/2.0/repositories/${repoKey}/pullrequests/${number}/merge/task-status/${taskId}` } },
        })
        return
      }
      this.#markMerged(pr)
      reply(200, {
        task_status: 'SUCCESS',
        merge_result: this.#prPayload(repoKey, pr, ''),
        links: { self: { href: `${this.baseUrl}/2.0/repositories/${repoKey}/pullrequests/${number}/merge/task-status/${taskId}` } },
      })
      return
    }

    // Pull request merge: POST /pullrequests/{id}/merge
    match = /^\/repositories\/([^/]+)\/([^/]+)\/pullrequests\/(\d+)\/merge$/.exec(apiPath)
    if (method === 'POST' && match !== null) {
      if (auth.mode === 'none') {
        reply(401, errorBody('Authentication required'))
        return
      }
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const number = Number(match[3])
      const pr = this.pullRequests.get(`${repoKey}#${number}`)
      if (pr === undefined) {
        reply(404, errorBody('Pull request not found'))
        return
      }
      if (pr.state !== 'OPEN') {
        reply(400, errorBody(`Pull request is ${pr.state}, not open`))
        return
      }
      const branch = pr.destination?.branch
      const rawStrategies = Array.isArray(branch?.merge_strategies) ? branch.merge_strategies : undefined
      const strategy = typeof body.merge_strategy === 'string' ? body.merge_strategy : branch?.default_merge_strategy ?? 'merge_commit'
      if (rawStrategies !== undefined && !rawStrategies.includes(strategy)) {
        reply(400, errorBody(`Merge strategy ${strategy} is not enabled for the destination branch`))
        return
      }
      if (this.mergeBehavior === 'conflict') {
        reply(400, errorBody('Pull request cannot be merged due to conflicts'))
        return
      }
      if (this.mergeBehavior === 'head-moved') {
        pr.source.commit.hash = short(SHAS.moved)
        reply(400, errorBody('Pull request source branch has changed'))
        return
      }
      if (this.mergeBehavior === 'server-error') {
        reply(500, errorBody('Bitbucket internal error'))
        return
      }
      if (this.mergeBehavior === 'server-error-merged') {
        this.#markMerged(pr)
        reply(500, errorBody('Bitbucket internal error'))
        return
      }
      if (this.mergeBehavior === 'async') {
        const taskId = `task-${number}`
        this.asyncTask = { repoKey, number, taskId, polls: 0 }
        this.taskPolls = 0
        reply(202, {}, {
          Location: `${this.baseUrl}/2.0/repositories/${repoKey}/pullrequests/${number}/merge/task-status/${taskId}`,
        })
        return
      }
      this.#markMerged(pr)
      reply(200, this.#prPayload(repoKey, pr, ''))
      return
    }

    // GET /pullrequests/{id}/mergeability/checks
    match = /^\/repositories\/([^/]+)\/([^/]+)\/pullrequests\/(\d+)\/mergeability\/checks$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const number = Number(match[3])
      if (!this.pullRequests.has(`${repoKey}#${number}`)) {
        reply(404, errorBody('Pull request not found'))
        return
      }
      const values = this.mergeability[`${repoKey}#${number}`] ?? []
      reply(200, { size: values.length, values })
      return
    }

    // GET /pullrequests/{id}/diff -> 302 to the pinned repo diff
    match = /^\/repositories\/([^/]+)\/([^/]+)\/pullrequests\/(\d+)\/diff$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const number = Number(match[3])
      if (!this.pullRequests.has(`${repoKey}#${number}`)) {
        reply(404, errorBody('Pull request not found'))
        return
      }
      reply(302, '', {
        Location: `${this.baseUrl}/2.0/repositories/${repoKey}/diff/${number}?from_pullrequest_id=${number}&topic=true`,
      })
      return
    }

    // GET /repositories/{workspace}/{repo_slug}/diff/{id} -> raw patch
    match = /^\/repositories\/([^/]+)\/([^/]+)\/diff\/(\d+)$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const number = Number(match[3])
      reply(200, this.diffs[`${repoKey}#${number}`] ?? '', { 'Content-Type': 'text/plain; charset=utf-8' })
      return
    }

    // GET /pullrequests/{id}/diffstat -> 302 to the pinned repo diffstat
    match = /^\/repositories\/([^/]+)\/([^/]+)\/pullrequests\/(\d+)\/diffstat$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const number = Number(match[3])
      if (!this.pullRequests.has(`${repoKey}#${number}`)) {
        reply(404, errorBody('Pull request not found'))
        return
      }
      reply(302, '', {
        Location: `${this.baseUrl}/2.0/repositories/${repoKey}/diffstat/${number}?from_pullrequest_id=${number}&topic=true`,
      })
      return
    }

    // GET /repositories/{workspace}/{repo_slug}/diffstat/{id} -> paginated diffstat
    match = /^\/repositories\/([^/]+)\/([^/]+)\/diffstat\/(\d+)$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const number = Number(match[3])
      const all = this.diffstats[`${repoKey}#${number}`] ?? []
      const page = Math.max(1, Number.parseInt(query.page ?? '1', 10) || 1)
      const perPage = pageLength(query.pagelen, 100, 10)
      const start = (page - 1) * perPage
      const response = {
        values: all.slice(start, start + perPage),
        page,
        pagelen: perPage,
        size: all.length,
      }
      if (start + perPage < all.length) response.next = this.#nextLink(url, apiPath, page + 1)
      reply(200, response)
      return
    }

    // GET /repositories/{workspace}/{repo_slug}/src/{commit}/{path}
    match = /^\/repositories\/([^/]+)\/([^/]+)\/src\/([^/]+)\/(.+)$/.exec(apiPath)
    if (method === 'GET' && match !== null) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const commitRef = decodeSegment(match[3])
      const path = match[4].split('/').map(decodeSegment).join('/')
      const full = this.#resolveCommit(repoKey, commitRef)
      if (full === undefined) {
        reply(404, errorBody('Commit not found'))
        return
      }
      const key = `${repoKey}:${path}`
      if (Object.prototype.hasOwnProperty.call(this.contents, key)) {
        if (query.format === 'meta') {
          reply(200, {
            type: 'commit_file',
            path,
            commit: { type: 'commit', hash: full },
            size: Buffer.byteLength(this.contents[key], 'utf8'),
          })
        } else {
          reply(200, this.contents[key], { 'Content-Type': 'text/plain; charset=utf-8' })
        }
        return
      }
      const prefix = `${repoKey}:${path}/`
      const entries = Object.keys(this.contents).filter(entry => entry.startsWith(prefix))
      if (entries.length > 0) {
        if (query.format === 'meta') {
          reply(200, { type: 'commit_directory', path, commit: { type: 'commit', hash: full } })
        } else {
          reply(200, {
            values: entries.map(entry => ({
              type: 'commit_file',
              path: entry.slice(`${repoKey}:`.length),
              commit: { type: 'commit', hash: full },
            })),
          })
        }
        return
      }
      reply(404, errorBody('File not found'))
      return
    }

    // GET/PUT /repositories/{workspace}/{repo_slug}/pullrequests/{id}
    match = /^\/repositories\/([^/]+)\/([^/]+)\/pullrequests\/(\d+)$/.exec(apiPath)
    if (match !== null && (method === 'GET' || method === 'PUT')) {
      const repoKey = `${decodeSegment(match[1])}/${decodeSegment(match[2])}`
      const number = Number(match[3])
      const pr = this.pullRequests.get(`${repoKey}#${number}`)
      if (pr === undefined) {
        reply(404, errorBody('Pull request not found'))
        return
      }
      if (method === 'GET') {
        reply(200, this.#prPayload(repoKey, pr, query.fields ?? ''))
        return
      }
      if (auth.mode === 'none') {
        reply(401, errorBody('Authentication required'))
        return
      }
      if (pr.state !== 'OPEN') {
        reply(400, errorBody('Only open pull requests can be mutated'))
        return
      }
      if (typeof body.draft === 'boolean') pr.draft = body.draft
      reply(200, this.#prPayload(repoKey, pr, query.fields ?? ''))
      return
    }

    reply(404, errorBody('Not Found'))
  }
}

export { TOKEN, EMAIL }
