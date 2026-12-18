/** Pure mapping from Bitbucket Cloud REST API 2.0 payloads onto DSH 0.3.0-rc.3/rc.4 forge values. */

import { isCommit, isObjectName } from './urls.js'

/** Require a string field from a Bitbucket payload. */
function requireString(value, field) {
  if (typeof value !== 'string') throw new Error(`unexpected Bitbucket response: ${field} is missing or not a string`)
  return value
}

/** Require a non-empty string field. */
function requireNonEmptyString(value, field) {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`unexpected Bitbucket response: ${field} is missing or empty`)
  return value
}

/** Require an ISO 8601 timestamp string. */
function requireIso(value, field) {
  if (typeof value !== 'string' || value.length === 0 || Number.isNaN(Date.parse(value))) {
    throw new Error(`unexpected Bitbucket response: ${field} is not an ISO 8601 time`)
  }
  return value
}

/** Accept an ISO 8601 timestamp or null. */
function isoOrNull(value) {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value)) ? value : null
}

/** Parse a Bitbucket count; missing values count as zero. */
function nonNegativeInt(value, field = 'count') {
  if (value === undefined || value === null || value === '') return 0
  const number = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error(`unexpected Bitbucket response: ${field} is not a non-negative integer (${JSON.stringify(value)})`)
  }
  return number
}

/** Bitbucket pull request state onto DSH's lifecycle states. */
export function stateOf(pr) {
  const raw = typeof pr?.state === 'string' ? pr.state.toUpperCase() : ''
  switch (raw) {
    case 'OPEN':
      return 'open'
    case 'MERGED':
      return 'merged'
    case 'DECLINED':
    case 'SUPERSEDED':
      return 'closed'
    default:
      throw new Error(`unexpected Bitbucket response: unknown pull request state ${JSON.stringify(pr?.state)}`)
  }
}

/**
 * Best available account login. Bitbucket accounts created after usernames were retired have no
 * `username`, only `nickname`; older accounts report `username`. `display_name` is the last resort.
 * @param {unknown} account
 * @returns {string | null}
 */
export function loginOf(account) {
  if (account === null || typeof account !== 'object') return null
  for (const field of ['username', 'nickname', 'display_name']) {
    const value = account[field]
    if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  }
  return null
}

/** Stable identity of a Bitbucket account within one payload, for matching reviewers to participants. */
function identityOf(account) {
  if (account === null || typeof account !== 'object') return undefined
  for (const field of ['uuid', 'account_id']) {
    const value = account[field]
    if (typeof value === 'string' && value.length > 0) return `${field}:${value.toLowerCase()}`
  }
  const login = loginOf(account)
  return login === null ? undefined : `login:${login.toLowerCase()}`
}

/** Bitbucket account kind onto DSH reviewer kind. */
function kindOf(account) {
  if (account?.type === 'team') return 'team'
  if (account?.type === 'app_user' || account?.kind === 'project_access_token') return 'bot'
  return 'user'
}

/** Avatar URL of a Bitbucket account, or null. */
function avatarOf(account) {
  const href = account?.links?.avatar?.href
  return typeof href === 'string' && href.length > 0 ? href : null
}

/** Map a participant's approval state onto a DSH review verdict, or null before any review. */
export function verdictOf(participant) {
  if (participant === null || typeof participant !== 'object') return null
  if (participant.state === 'approved' || participant.approved === true) return 'approved'
  if (participant.state === 'changes_requested') return 'changes-requested'
  return null
}

/**
 * Build DSH reviewers from Bitbucket's requested `reviewers` list, then participants who approved
 * or requested changes. Bitbucket reports no per-review commit and no dismissed verdict, and a
 * participant who only commented is not a reviewer. The author is never listed.
 *
 * @param {Record<string, any>} pr
 * @param {{ maxReviewers: number }} options
 * @returns {{ reviewers: object[], reviewersTruncated: boolean }}
 */
export function reviewersOf(pr, { maxReviewers }) {
  const participants = Array.isArray(pr?.participants) ? pr.participants.filter(item => item !== null && typeof item === 'object') : []
  const participantByKey = new Map()
  for (const participant of participants) {
    const key = identityOf(participant.user)
    if (key !== undefined) participantByKey.set(key, participant)
  }
  const authorKeys = new Set()
  const authorKey = identityOf(pr?.author)
  if (authorKey !== undefined) authorKeys.add(authorKey)
  const authorLogin = loginOf(pr?.author)?.toLowerCase()

  const seen = new Set()
  const mapped = []
  const add = (user, requested) => {
    if (user === null || typeof user !== 'object') return
    const login = loginOf(user)
    if (login === null) return
    const key = identityOf(user)
    if (key !== undefined && (seen.has(key) || authorKeys.has(key))) return
    if (login.toLowerCase() === authorLogin) return
    if (seen.has(`login:${login.toLowerCase()}`)) return
    if (key !== undefined) seen.add(key)
    seen.add(`login:${login.toLowerCase()}`)
    const participant = participantByKey.get(key)
    mapped.push({
      kind: kindOf(user),
      login,
      avatarUrl: avatarOf(user),
      requested,
      codeOwner: false,
      verdict: verdictOf(participant),
      reviewedSha: null,
    })
  }

  const requestedUsers = Array.isArray(pr?.reviewers) ? pr.reviewers : []
  for (const user of requestedUsers) add(user, true)
  for (const participant of participants) {
    if (verdictOf(participant) === null) continue
    add(participant.user, false)
  }

  const reviewers = mapped.slice(0, maxReviewers)
  return { reviewers, reviewersTruncated: mapped.length > reviewers.length }
}

/**
 * Aggregate review outcome. Bitbucket reports no single decision; this approximates one from
 * requested reviewers and participant approvals. A change request with no requested reviewers
 * reports `none` even if a participant approved without being asked.
 *
 * @param {Record<string, any>} pr
 * @returns {'approved' | 'changes-requested' | 'review-required' | 'none'}
 */
export function reviewDecisionOf(pr) {
  const participants = Array.isArray(pr?.participants) ? pr.participants.filter(item => item !== null && typeof item === 'object') : []
  const authorKeys = new Set()
  const authorKey = identityOf(pr?.author)
  if (authorKey !== undefined) authorKeys.add(authorKey)
  const authorLogin = loginOf(pr?.author)?.toLowerCase()
  const byKey = new Map()
  for (const participant of participants) {
    const key = identityOf(participant.user)
    if (key !== undefined) byKey.set(key, participant)
  }
  const forUser = (user) => {
    const key = identityOf(user)
    return byKey.get(key)
  }
  const requested = (Array.isArray(pr?.reviewers) ? pr.reviewers : []).filter((user) => {
    if (user === null || typeof user !== 'object') return false
    const key = identityOf(user)
    if (key !== undefined && authorKeys.has(key)) return false
    const login = loginOf(user)
    return login === null || login.toLowerCase() !== authorLogin
  })

  for (const participant of participants) {
    const key = identityOf(participant.user)
    if (key !== undefined && authorKeys.has(key)) continue
    const login = loginOf(participant.user)
    if (login !== null && login.toLowerCase() === authorLogin) continue
    if (verdictOf(participant) === 'changes-requested') return 'changes-requested'
  }
  if (requested.length === 0) return 'none'
  const approved = requested.every(user => verdictOf(forUser(user)) === 'approved')
  return approved ? 'approved' : 'review-required'
}

/** Bitbucket merge strategy onto DSH's merge methods, or undefined for an unknown strategy. */
const STRATEGY_TO_METHOD = Object.freeze({
  merge_commit: 'merge',
  squash: 'squash',
  squash_fast_forward: 'squash',
  rebase_fast_forward: 'rebase',
  rebase_merge: 'rebase',
  // DSH has no fast-forward method. A fast-forward merge produces linear history without a merge
  // commit, which is the closest of the three available methods to `rebase`; documented.
  fast_forward: 'rebase',
})

/**
 * Merge methods the destination branch accepts, the repository's default merge strategy first.
 * Falls back to configured methods when Bitbucket omits `merge_strategies`.
 *
 * @param {Record<string, any>} pr
 * @param {readonly string[]} fallback
 * @returns {string[]}
 */
export function mergeMethodsOf(pr, fallback) {
  const branch = pr?.destination?.branch
  const raw = Array.isArray(branch?.merge_strategies)
    ? branch.merge_strategies.filter(strategy => typeof strategy === 'string')
    : []
  const methods = []
  const add = (method) => {
    if (method !== undefined && !methods.includes(method)) methods.push(method)
  }
  add(STRATEGY_TO_METHOD[branch?.default_merge_strategy])
  for (const strategy of raw) add(STRATEGY_TO_METHOD[strategy])
  return methods.length > 0 ? methods : [...fallback]
}

/**
 * Pick the concrete Bitbucket merge strategy for one DSH merge method from the destination
 * branch's accepted strategies. Returns null when the branch reports strategies and none of them
 * can express the method.
 *
 * @param {'merge' | 'squash' | 'rebase'} method
 * @param {Record<string, any> | undefined} branch - `pr.destination.branch`.
 * @returns {string | null}
 */
export function concreteMergeStrategy(method, branch) {
  const preferences = {
    merge: ['merge_commit'],
    squash: ['squash', 'squash_fast_forward'],
    rebase: ['rebase_fast_forward', 'rebase_merge', 'fast_forward'],
  }
  const preferred = preferences[method]
  if (preferred === undefined) return null
  const raw = Array.isArray(branch?.merge_strategies)
    ? branch.merge_strategies.filter(strategy => typeof strategy === 'string')
    : undefined
  if (raw !== undefined && raw.length > 0) {
    return preferred.find(strategy => raw.includes(strategy)) ?? null
  }
  return { merge: 'merge_commit', squash: 'squash', rebase: 'rebase_fast_forward' }[method] ?? null
}

/** Map one Bitbucket commit status state onto DSH's normalized check state. */
export function checkStateOf(state) {
  const value = typeof state === 'string' ? state.trim().toUpperCase() : ''
  switch (value) {
    case 'SUCCESSFUL':
      return 'success'
    case 'FAILED':
      return 'failure'
    case 'STOPPED':
      return 'cancelled'
    case 'INPROGRESS':
      return 'pending'
    default:
      // An unrecognized state is not a pass; keep the rollup non-passing until Bitbucket updates it.
      return 'pending'
  }
}

/**
 * Map Bitbucket commit statuses onto DSH checks. Bitbucket reports only one kind of check (build
 * status); it has no workflow name, no rerun identity, and only `created_on`/`updated_on`, so
 * `startedAt` is the creation time and `completedAt` is the last update of a terminal status.
 *
 * @param {readonly any[]} statuses
 * @returns {{ checks: readonly object[], checksRollup: 'none' | 'pending' | 'success' | 'failure' }}
 */
export function checksOf(statuses) {
  const checked = Array.isArray(statuses) ? statuses : []
  const checks = checked.map((status) => {
    const state = checkStateOf(status?.state)
    const terminal = state === 'success' || state === 'failure' || state === 'cancelled' || state === 'skipped' || state === 'neutral'
    const name = typeof status?.name === 'string' && status.name.length > 0
      ? status.name
      : (typeof status?.key === 'string' && status.key.length > 0 ? status.key : 'unnamed')
    const url = (typeof status?.url === 'string' && status.url.length > 0 ? status.url : undefined)
      ?? (typeof status?.links?.self?.href === 'string' && status.links.self.href.length > 0 ? status.links.self.href : null)
    return {
      name,
      state,
      url,
      workflow: null,
      startedAt: isoOrNull(status?.created_on),
      completedAt: terminal ? isoOrNull(status?.updated_on) : null,
      rerun: null,
    }
  })
  return { checks, checksRollup: rollupOf(checks) }
}

/**
 * Derive the combined check outcome from mapped checks. Cancelled checks keep the rollup
 * non-passing, as DSH documents for its normalized checks.
 * @param {readonly { state: string }[]} checks
 * @returns {'none' | 'pending' | 'success' | 'failure'}
 */
export function rollupOf(checks) {
  if (checks.length === 0) return 'none'
  if (checks.some(check => check.state === 'pending')) return 'pending'
  if (checks.some(check => check.state === 'failure' || check.state === 'cancelled')) return 'failure'
  return 'success'
}

/**
 * Sum the per-file diffstat additions and deletions Bitbucket reports.
 * @param {readonly any[]} files
 * @returns {{ additions: number, deletions: number }}
 */
export function sumDiffstat(files) {
  if (!Array.isArray(files)) throw new Error('unexpected Bitbucket response: diffstat values are not an array')
  let additions = 0
  let deletions = 0
  for (const file of files) {
    additions += nonNegativeInt(file?.lines_added, 'lines_added')
    deletions += nonNegativeInt(file?.lines_removed, 'lines_removed')
  }
  return { additions, deletions }
}

/**
 * Build a DSH `ChangeRequestSnapshot` from a Bitbucket pull request, its resolved head commit,
 * checks, diffstat sum, and mergeability state.
 *
 * Omitted DSH capabilities (`stateChanges`, `autoMerge`, `baseSha`) are intentionally absent from
 * the result. `headSha` is the full commit object name resolved from Bitbucket's abbreviated
 * source commit hash.
 *
 * @param {object} input
 * @param {{ repository: object, number: number }} input.ref
 * @param {Record<string, any>} input.pr - Bitbucket pull request payload (detail endpoint).
 * @param {string} input.headSha - full source commit hash.
 * @param {'open' | 'closed' | 'merged'} input.state
 * @param {{ checks: readonly object[], checksRollup: string, checksTruncated: boolean }} input.checksData
 * @param {{ additions: number, deletions: number }} input.stats
 * @param {{ mergeability: 'mergeable' | 'conflicting' | 'unknown', mergeReady: boolean }} input.mergeState
 * @param {{ mergeMethods: readonly string[], maxReviewers: number }} input.options
 * @returns {object}
 */
export function snapshotFromBitbucket({ ref, pr, headSha, state, checksData, stats, mergeState, options }) {
  if (pr === null || typeof pr !== 'object' || Array.isArray(pr)) throw new Error('unexpected Bitbucket response: pull request is not an object')
  if (pr.id !== undefined && Number(pr.id) !== ref.number) {
    throw new Error(`unexpected Bitbucket response: pull request number ${pr.id} does not match requested ${ref.number}`)
  }
  if (!isCommit(headSha)) throw new Error('unexpected Bitbucket response: head commit is not a full object name')
  const reportedHead = pr.source?.commit?.hash
  if (!isObjectName(reportedHead) || !headSha.toLowerCase().startsWith(reportedHead.toLowerCase())) {
    throw new Error('unexpected Bitbucket response: resolved head commit does not match the pull request source commit')
  }
  if (stateOf(pr) !== state) throw new Error('unexpected Bitbucket response: pull request state changed while reading')
  if (checksData === null || typeof checksData !== 'object') throw new Error('unexpected Bitbucket response: checks are missing')
  if (stats === null || typeof stats !== 'object') throw new Error('unexpected Bitbucket response: diffstat is missing')
  if (mergeState === null || typeof mergeState !== 'object') throw new Error('unexpected Bitbucket response: mergeability is missing')

  const title = requireString(pr.title, 'title')
  const draft = pr.draft === true
  const headBranch = requireNonEmptyString(pr.source?.branch?.name, 'source.branch.name')
  const baseBranch = requireNonEmptyString(pr.destination?.branch?.name, 'destination.branch.name')
  const updatedAt = requireIso(pr.updated_on, 'updated_on')
  const author = loginOf(pr.author)
  const url = typeof pr.links?.html?.href === 'string' && pr.links.html.href.length > 0
    ? pr.links.html.href
    : `https://${ref.repository.host}/${ref.repository.owner}/${ref.repository.name}/pull-requests/${ref.number}`
  const { reviewers, reviewersTruncated } = reviewersOf(pr, { maxReviewers: options.maxReviewers })
  const reviewDecision = reviewDecisionOf(pr)
  const mergeability = state === 'open' ? mergeState.mergeability : 'unknown'
  const mergeReady = state === 'open' && !draft && mergeState.mergeReady === true
  const mergeMethods = mergeMethodsOf(pr, options.mergeMethods)
  const closedAt = state === 'open' ? null : (isoOrNull(pr.closed_on) ?? isoOrNull(pr.updated_on))

  return {
    ref,
    url,
    title,
    state,
    draft,
    author,
    headBranch,
    headSha,
    baseBranch,
    additions: nonNegativeInt(stats.additions, 'additions'),
    deletions: nonNegativeInt(stats.deletions, 'deletions'),
    mergeability,
    mergeReady,
    mergeMethods,
    branchUpdates: [],
    reviewDecision,
    reviewers,
    reviewersTruncated,
    canRequestReviews: false,
    checks: checksData.checks,
    checksRollup: checksData.checksRollup,
    checksTruncated: checksData.checksTruncated,
    canRerunChecks: false,
    unresolvedThreads: 0,
    threadsTruncated: false,
    closingIssues: [],
    closingIssuesTruncated: false,
    updatedAt,
    closedAt,
  }
}

/**
 * Build a DSH `ChangeRequestDescription` from a Bitbucket pull request payload. Bitbucket pull
 * requests have no labels, and their image addresses are not rewritten, so `labels` is empty,
 * `images` is empty, and `imagesExpireAt` is null.
 *
 * @param {Record<string, any>} pr - Bitbucket pull request payload.
 * @returns {object} DSH change request description.
 */
export function descriptionFromBitbucket(pr) {
  if (pr === null || typeof pr !== 'object' || Array.isArray(pr)) throw new Error('unexpected Bitbucket response: pull request is not an object')
  const body = typeof pr.description === 'string' ? pr.description : ''
  const createdAt = requireIso(pr.created_on, 'created_on')
  return {
    body,
    labels: [],
    labelsTruncated: false,
    images: {},
    imagesExpireAt: null,
    createdAt,
  }
}
