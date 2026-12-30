/** Minimal Bitbucket Cloud REST API 2.0 HTTP client with credential redaction and failure classification. */

/** User-Agent sent with every request. */
const USER_AGENT = 'dsh-forge-bitbucket/0.1.1'

/** Bitbucket Cloud API base when configuration overrides none. */
export const DEFAULT_API_BASE_URL = 'https://api.bitbucket.org/2.0'

/** Wording Bitbucket uses for rate-limit refusals on 403/429 answers. */
const RATE_LIMIT = /rate[\s_-]*limit|too many requests|request limit/i

/**
 * Remove credentials from diagnostics, discard HTML error pages, and bound the length.
 *
 * @param {unknown} text - raw diagnostic.
 * @param {readonly string[]} [secrets] - values that must never appear.
 * @returns {string}
 */
export function sanitizeDiagnostic(text, secrets = []) {
  let out = String(text ?? '')
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length > 0) out = out.split(secret).join('[redacted]')
  }
  out = out.replace(/(authorization\s*[:=]\s*)[^\s,;]+/gi, '$1[redacted]')
  if (out.trimStart().startsWith('<')) return ''
  out = out.replace(/\s+/g, ' ').trim()
  return out.length > 500 ? `${out.slice(0, 497)}...` : out
}

/** Extract a human-readable message from a Bitbucket error body or plain-text response. */
function errorMessage(data, text, secrets) {
  const candidates = []
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
    if (typeof data.message === 'string') candidates.push(data.message)
    if (data.error !== null && typeof data.error === 'object' && !Array.isArray(data.error)) {
      if (typeof data.error.message === 'string') candidates.push(data.error.message)
      if (typeof data.error.detail === 'string') candidates.push(data.error.detail)
    }
    if (typeof data.detail === 'string') candidates.push(data.detail)
    const required = data.required ?? data.error?.required
    const granted = data.granted ?? data.error?.granted
    if (Array.isArray(required) && required.length > 0) {
      candidates.push(`required scopes: ${required.map(String).join(', ')}`)
    }
    if (Array.isArray(granted) && granted.length > 0) {
      candidates.push(`granted scopes: ${granted.map(String).join(', ')}`)
    }
  }
  for (const candidate of candidates) {
    const sanitized = sanitizeDiagnostic(candidate, secrets)
    if (sanitized.length > 0) return sanitized
  }
  const firstLine = String(text ?? '').split('\n').map(line => line.trim()).find(line => line.length > 0) ?? ''
  const sanitized = sanitizeDiagnostic(firstLine, secrets)
  return sanitized.length > 0 ? sanitized : undefined
}

/**
 * One failed Bitbucket request or response.
 *
 * `kind` says what failed: `http` (non-2xx status), `parse` (a JSON response could not be
 * parsed), `network` (the request could not be completed), `timeout` (the configured per-request
 * deadline elapsed), `too-large` (the answer exceeded the byte budget or Bitbucket answered 555),
 * or `aborted` (the caller's signal aborted). `ambiguous` marks outcomes where a write may have
 * reached Bitbucket.
 */
export class BitbucketHttpError extends Error {
  /**
   * @param {string} message - sanitized diagnostic; never contains credentials.
   * @param {{ status?: number, kind?: string, rateLimited?: boolean, ambiguous?: boolean }} [details]
   */
  constructor(message, { status = undefined, kind = 'http', rateLimited = false, ambiguous = false } = {}) {
    super(message)
    this.name = 'BitbucketHttpError'
    this.status = status
    this.kind = kind
    this.rateLimited = rateLimited
    this.ambiguous = ambiguous
  }
}

/**
 * HTTP client for one provider instance. Credentials are held in private fields and sent only in
 * the `Authorization` header: `Bearer <token>` in bearer mode, or `Basic base64(email:token)` in
 * basic mode (an Atlassian API token).
 */
export class BitbucketClient {
  #token
  #authMode
  #email
  #timeoutMs
  #maxOutputBytes
  #apiBaseUrl
  #origin
  #basePath

  /**
   * @param {{ token?: string, authMode?: string, email?: string, timeoutMs: number, maxOutputBytes: number, apiBaseUrl?: string }} options
   */
  constructor({ token = '', authMode = 'bearer', email = '', timeoutMs, maxOutputBytes, apiBaseUrl = undefined }) {
    this.#token = token
    this.#authMode = authMode
    this.#email = email
    this.#timeoutMs = timeoutMs
    this.#maxOutputBytes = maxOutputBytes
    this.#apiBaseUrl = (apiBaseUrl ?? DEFAULT_API_BASE_URL).replace(/\/+$/, '')
    const parsed = new URL(this.#apiBaseUrl)
    this.#origin = parsed.origin
    this.#basePath = parsed.pathname.replace(/\/+$/, '')
  }

  /** API base URL, without a trailing slash. */
  get apiBaseUrl() {
    return this.#apiBaseUrl
  }

  /** The `Authorization` value for the configured credentials, or undefined without a token. */
  #authorization() {
    if (this.#token.length === 0) return undefined
    if (this.#authMode === 'basic') {
      if (this.#email.length === 0) return undefined
      return `Basic ${Buffer.from(`${this.#email}:${this.#token}`, 'utf8').toString('base64')}`
    }
    return `Bearer ${this.#token}`
  }

  /** Values that diagnostics must never contain. */
  #secrets() {
    const authorization = this.#authorization()
    return [this.#token, authorization?.split(' ')[1] ?? '']
  }

  /**
   * Validate an absolute or API-relative link Bitbucket returned, such as a pagination `next`, a
   * diff link, or a merge task-status `Location`, and return it as an absolute URL. Links must
   * stay on the configured API origin and under the configured API path.
   *
   * @param {string} link
   * @returns {string}
   * @throws {BitbucketHttpError} when the link leaves the configured API.
   */
  resolveApiLink(link) {
    if (typeof link !== 'string' || link.length === 0) {
      throw new BitbucketHttpError('Bitbucket returned an empty link', { kind: 'parse' })
    }
    let url
    try {
      url = new URL(link, `${this.#apiBaseUrl}/`)
    } catch {
      throw new BitbucketHttpError('Bitbucket returned an invalid link', { kind: 'parse' })
    }
    if (url.origin !== this.#origin) {
      throw new BitbucketHttpError('Bitbucket returned a link outside its API origin', { kind: 'parse' })
    }
    if (url.pathname !== this.#basePath && !url.pathname.startsWith(`${this.#basePath}/`)) {
      throw new BitbucketHttpError('Bitbucket returned a link outside its API path', { kind: 'parse' })
    }
    return url.href
  }

  /**
   * Run one API request.
   *
   * @param {string} method - HTTP method.
   * @param {string | undefined} path - API path starting with `/`, with every dynamic segment already encoded.
   * @param {object} [options]
   * @param {string} [options.link] - absolute or API-relative link from a Bitbucket response; takes the place of `path`.
   * @param {Record<string, unknown>} [options.query] - query parameters; `undefined`, `null`, and `''` are omitted; arrays repeat the name.
   * @param {unknown} [options.json] - JSON request body.
   * @param {AbortSignal} [options.signal] - caller cancellation.
   * @param {number} [options.maxBytes] - response byte budget; defaults to `maxOutputBytes`.
   * @param {boolean} [options.expectJson] - whether a non-empty 2xx answer must be JSON; defaults to `true`.
   * @param {string} [options.accept] - `Accept` header; defaults to `application/json`.
   * @param {Record<string, string>} [options.headers] - extra request headers.
   * @returns {Promise<{ status: number, headers: Headers, text: string, data: unknown }>}
   * @throws {BitbucketHttpError} on any failed request; aborts use `kind: 'aborted'`.
   */
  async request(method, path, {
    link = undefined, query = {}, json = undefined, signal,
    maxBytes = this.#maxOutputBytes, expectJson = true, accept = 'application/json', headers: extraHeaders = {},
  } = {}) {
    let url
    if (link !== undefined) {
      url = new URL(this.resolveApiLink(link))
    } else {
      if (typeof path !== 'string' || !path.startsWith('/')) {
        throw new BitbucketHttpError('forge-bitbucket: API path must start with /', { kind: 'parse' })
      }
      url = new URL(`${this.#apiBaseUrl}${path}`)
    }
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue
      if (Array.isArray(value)) {
        for (const item of value) {
          if (item !== undefined && item !== null && item !== '') url.searchParams.append(key, String(item))
        }
      } else {
        url.searchParams.set(key, String(value))
      }
    }

    const headers = { Accept: accept, 'User-Agent': USER_AGENT, ...extraHeaders }
    const authorization = this.#authorization()
    if (authorization !== undefined) headers.Authorization = authorization
    let body
    if (json !== undefined) {
      headers['Content-Type'] = 'application/json'
      body = JSON.stringify(json)
    }

    const timeoutSignal = AbortSignal.timeout(this.#timeoutMs)
    const scoped = signal === undefined ? undefined : new AbortController()
    const onCallerAbort = scoped ? () => scoped.abort(signal.reason) : undefined
    const onTimeoutAbort = scoped ? () => scoped.abort(timeoutSignal.reason) : undefined
    if (scoped && onCallerAbort && onTimeoutAbort) {
      if (signal.aborted) scoped.abort(signal.reason)
      else if (timeoutSignal.aborted) scoped.abort(timeoutSignal.reason)
      else {
        signal.addEventListener('abort', onCallerAbort, { once: true })
        timeoutSignal.addEventListener('abort', onTimeoutAbort, { once: true })
      }
    }
    const combined = scoped ? scoped.signal : timeoutSignal
    let response
    let text
    try {
      response = await fetch(url, { method, headers, body, signal: combined, redirect: 'follow' })
      text = await response.text()
    } catch (error) {
      if (signal?.aborted) throw new BitbucketHttpError('Bitbucket request aborted', { kind: 'aborted' })
      if (timeoutSignal.aborted) {
        throw new BitbucketHttpError(`Bitbucket request timed out after ${this.#timeoutMs}ms`, { kind: 'timeout', ambiguous: true })
      }
      const cause = sanitizeDiagnostic(error?.cause?.message ?? error?.message ?? String(error), this.#secrets())
      throw new BitbucketHttpError(`Bitbucket request failed: ${cause || 'network error'}`, { kind: 'network', ambiguous: true })
    } finally {
      if (onCallerAbort) signal.removeEventListener('abort', onCallerAbort)
      if (onTimeoutAbort) timeoutSignal.removeEventListener('abort', onTimeoutAbort)
    }

    const bytes = Buffer.byteLength(text, 'utf8')
    if (bytes > maxBytes) {
      throw new BitbucketHttpError(`Bitbucket response exceeded the ${maxBytes}-byte limit`, {
        status: response.status, kind: 'too-large', ambiguous: response.ok,
      })
    }

    let data
    let parsed = false
    if (text.trim().length > 0) {
      try {
        data = JSON.parse(text)
        parsed = true
      } catch {
        data = undefined
      }
    }

    if (!response.ok) {
      const secrets = this.#secrets()
      const message = errorMessage(data, text, secrets) ?? `Bitbucket answered HTTP ${response.status}`
      const rateLimited = response.status === 429 || RATE_LIMIT.test(message) || RATE_LIMIT.test(text.slice(0, 500))
      throw new BitbucketHttpError(message, {
        status: response.status,
        kind: response.status === 555 ? 'too-large' : 'http',
        rateLimited,
        ambiguous: response.status >= 500 || response.status === 408,
      })
    }

    if (expectJson && text.trim().length > 0 && !parsed) {
      throw new BitbucketHttpError('Bitbucket returned a response that is not valid JSON', {
        status: response.status, kind: 'parse', ambiguous: true,
      })
    }

    return { status: response.status, headers: response.headers, text, data: parsed ? data : undefined }
  }
}
