/** Bitbucket Cloud remote URL, pull-request URL, and repository path handling. */

/** Characters Bitbucket permits in workspace and repository slugs. */
const SEGMENT = /^[A-Za-z0-9_.-]+$/

/** A host name with an optional port, as configuration and URLs spell it. */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d+)?$/i

/** A full SHA-1 or SHA-256 object name. */
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i

/**
 * A Bitbucket object name as pull request payloads report it. Bitbucket abbreviates commits in
 * pull request payloads to 12 characters, so shorter names must be accepted and resolved first.
 */
const OBJECT_NAME = /^[0-9a-f]{7,64}$/i

/**
 * Check one workspace or repository slug.
 * @param {unknown} value - candidate segment.
 * @returns {boolean} whether Bitbucket permits the segment and it is not a dot path.
 */
export function isSegment(value) {
  return typeof value === 'string' && SEGMENT.test(value) && value !== '.' && value !== '..'
}

/**
 * Check a host name with an optional port.
 * @param {unknown} value - candidate host.
 * @returns {boolean}
 */
export function isHost(value) {
  return typeof value === 'string' && HOST.test(value)
}

/**
 * Whether a value is a full commit object name that can be named as a snapshot head.
 * @param {unknown} value - candidate commit.
 * @returns {boolean}
 */
export function isCommit(value) {
  return typeof value === 'string' && COMMIT.test(value)
}

/**
 * Whether a value looks like an abbreviated or full object name in a pull request payload.
 * @param {unknown} value - candidate object name.
 * @returns {boolean}
 */
export function isObjectName(value) {
  return typeof value === 'string' && OBJECT_NAME.test(value)
}

/**
 * Validate a Git remote URL's host, workspace, and repository name.
 *
 * Accepts `http(s)://[user@]host[:port]/workspace/name`, `ssh://[user@]host[:port]/workspace/name`,
 * `git://host/workspace/name`, and the scp-like `[user@]host:workspace/name`, each with an optional
 * `.git` suffix or trailing slash. HTTP(S) ports belong to the host identity; SSH and Git
 * transport ports do not.
 *
 * @param {string} url - fetch or push URL as Git reports it.
 * @returns {{ host: string, owner: string, name: string } | undefined}
 */
export function parseRemoteUrl(url) {
  if (typeof url !== 'string') return undefined
  const trimmed = url.trim()
  const scheme = /^https?:\/\/(?:[^@/]+@)?([^/:]+(?::\d+)?)\/(.+)$/i.exec(trimmed)
    ?? /^(?:ssh|git):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(trimmed)
  const scp = scheme === null ? /^(?:[^@/:]+@)?([^/:]+):(?!\/\/)(.+)$/.exec(trimmed) : null
  const match = scheme ?? scp
  if (match === null) return undefined
  const [, host = '', rawPath = ''] = match
  if (!isHost(host)) return undefined
  const path = rawPath.replace(/\/+$/, '').replace(/\.git$/i, '')
  const parts = path.split('/')
  if (parts.length !== 2) return undefined
  const [owner = '', name = ''] = parts
  if (!isSegment(owner) || !isSegment(name)) return undefined
  return { host: host.toLowerCase(), owner, name }
}

/**
 * Parse a Bitbucket Cloud pull-request web URL such as
 * `https://bitbucket.org/workspace/name/pull-requests/12/files`.
 * @param {string} url - web URL of a pull request.
 * @returns {{ host: string, owner: string, name: string, number: number } | undefined}
 */
export function parseChangeRequestUrl(url) {
  if (typeof url !== 'string') return undefined
  const match = /^https?:\/\/([^/]+)\/([^/]+)\/([^/]+)\/pull-requests\/(\d+)(?:[/?#].*)?$/i.exec(url.trim())
  if (match === null) return undefined
  const [, host = '', owner = '', name = '', digits = ''] = match
  const number = Number(digits)
  if (!isHost(host) || !isSegment(owner) || !isSegment(name) || !Number.isSafeInteger(number) || number <= 0) return undefined
  return { host: host.toLowerCase(), owner, name, number }
}

/**
 * Validate a repository before its workspace and name are inlined into an API path or URL.
 * @param {{ host: string, owner: string, name: string }} repository
 * @returns {{ host: string, owner: string, name: string }}
 * @throws when the owner or name is not a permitted segment.
 */
export function checkedRepositoryParts(repository) {
  const { owner, name } = repository ?? {}
  if (!isSegment(owner) || !isSegment(name)) {
    throw new Error(`forge-bitbucket: invalid repository ${JSON.stringify(`${owner}/${name}`)}`)
  }
  return repository
}

/**
 * Validate a change request before its workspace, name, and number are inlined into a request.
 * @param {{ repository: { host: string, owner: string, name: string }, number: number }} ref
 * @returns {{ host: string, owner: string, name: string }}
 * @throws when the repository is invalid or the number is not a positive integer.
 */
export function checkedRepository(ref) {
  const repository = checkedRepositoryParts(ref?.repository)
  if (!Number.isSafeInteger(ref?.number) || ref.number <= 0) {
    throw new Error(`forge-bitbucket: invalid pull request number ${ref?.number}`)
  }
  return repository
}

/**
 * Encode a repository-relative file path for an API path or web URL, one segment at a time.
 * @param {string} path - repository-relative file path.
 * @returns {string} the encoded path, keeping `/` separators.
 * @throws when the path is empty, contains a NUL byte, or has an empty, `.`, or `..` segment.
 */
export function encodePath(path) {
  if (typeof path !== 'string' || path.length === 0 || path.includes('\0')) {
    throw new Error('forge-bitbucket: invalid repository path')
  }
  const segments = path.split('/')
  if (segments.some(segment => segment === '' || segment === '.' || segment === '..')) {
    throw new Error(`forge-bitbucket: invalid repository path ${JSON.stringify(path)}`)
  }
  return segments.map(segment => encodeURIComponent(segment)).join('/')
}

/**
 * Encode one workspace, repository, branch, or commit segment for an API path.
 * @param {string} value - segment to encode.
 * @returns {string}
 */
export function encodeSegment(value) {
  return encodeURIComponent(String(value))
}
