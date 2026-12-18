/** Configuration defaults, validation, and credential resolution for the Bitbucket Cloud provider. */

import { isHost } from './urls.js'

/** Largest delay a Node timer accepts, as DSH uses for its own timeouts. */
const MAX_TIMER_DELAY_MS = 2_147_483_647

/** Bitbucket merge strategies this provider can express through DSH's three merge methods. */
export const SUPPORTED_MERGE_METHODS = Object.freeze(['merge', 'squash', 'rebase'])

/** Authentication transports Bitbucket Cloud REST API 2.0 accepts. */
export const AUTH_MODES = Object.freeze(['bearer', 'basic'])

/** Default options; callers may override every field except the fixed provider identity. */
export const DEFAULT_CONFIG = Object.freeze({
  hosts: Object.freeze(['bitbucket.org']),
  tokenEnv: 'BITBUCKET_TOKEN',
  authMode: 'bearer',
  emailEnv: 'BITBUCKET_EMAIL',
  apiBaseUrl: undefined,
  timeoutMs: 15_000,
  maxOutputBytes: 8_388_608,
  maxFileBytes: 4_194_304,
  snapshotBatchSize: 8,
  maxConcurrentRequests: 4,
  maxChecksPages: 10,
  maxDiffstatPages: 20,
  maxHeadResults: 20,
  maxReviewers: 25,
  maxCachedCommits: 256,
  maxMergePollMs: 30_000,
  mergePollIntervalMs: 500,
  mergeMethods: Object.freeze(['merge', 'squash', 'rebase']),
})

/**
 * Validate and normalize provider configuration. Credentials are resolved separately by
 * {@link resolveToken} and {@link resolveEmail} and are never copied into the returned object.
 *
 * @param {Record<string, unknown>} [input]
 * @returns {Record<string, any>} normalized options, without credentials.
 * @throws when a field is invalid; the message is prefixed with `forge-bitbucket:`.
 */
export function resolveOptions(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('forge-bitbucket: config must be an object')
  }
  const options = { ...DEFAULT_CONFIG, ...input }

  const rawHosts = Array.isArray(options.hosts) ? options.hosts : undefined
  if (rawHosts === undefined || rawHosts.length === 0) throw new Error('forge-bitbucket: hosts must be a non-empty array of host names')
  const hosts = []
  for (const host of rawHosts) {
    if (typeof host !== 'string' || !isHost(host)) throw new Error(`forge-bitbucket: hosts contains an invalid host name ${JSON.stringify(host)}`)
    const lower = host.toLowerCase()
    if (!hosts.includes(lower)) hosts.push(lower)
  }

  if (typeof options.tokenEnv !== 'string' || options.tokenEnv.trim().length === 0) {
    throw new Error('forge-bitbucket: tokenEnv must be a non-empty environment variable name')
  }
  if (typeof options.emailEnv !== 'string' || options.emailEnv.trim().length === 0) {
    throw new Error('forge-bitbucket: emailEnv must be a non-empty environment variable name')
  }
  if (!AUTH_MODES.includes(options.authMode)) {
    throw new Error(`forge-bitbucket: authMode must be one of ${AUTH_MODES.join(', ')}`)
  }
  if (options.email !== undefined && options.email !== null && typeof options.email !== 'string') {
    throw new Error('forge-bitbucket: email must be a string')
  }
  if (options.token !== undefined && options.token !== null && typeof options.token !== 'string') {
    throw new Error('forge-bitbucket: token must be a string')
  }

  let apiBaseUrl
  if (options.apiBaseUrl !== undefined && options.apiBaseUrl !== null && options.apiBaseUrl !== '') {
    if (typeof options.apiBaseUrl !== 'string') throw new Error('forge-bitbucket: apiBaseUrl must be an HTTP(S) URL')
    let parsed
    try {
      parsed = new URL(options.apiBaseUrl)
    } catch {
      throw new Error(`forge-bitbucket: apiBaseUrl is not a valid URL: ${JSON.stringify(options.apiBaseUrl)}`)
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('forge-bitbucket: apiBaseUrl must use http or https')
    apiBaseUrl = options.apiBaseUrl.replace(/\/+$/, '')
  }

  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs <= 0 || options.timeoutMs > MAX_TIMER_DELAY_MS) {
    throw new Error(`forge-bitbucket: timeoutMs must be a positive integer no greater than ${MAX_TIMER_DELAY_MS}`)
  }
  for (const key of [
    'maxOutputBytes', 'maxFileBytes', 'snapshotBatchSize', 'maxConcurrentRequests', 'maxChecksPages', 'maxDiffstatPages',
    'maxHeadResults', 'maxReviewers', 'maxCachedCommits', 'maxMergePollMs', 'mergePollIntervalMs',
  ]) {
    if (!Number.isSafeInteger(options[key]) || options[key] <= 0) {
      throw new Error(`forge-bitbucket: ${key} must be a positive safe integer`)
    }
  }
  if (options.maxHeadResults > 100) throw new Error('forge-bitbucket: maxHeadResults must be no greater than 100')
  if (options.mergePollIntervalMs > options.maxMergePollMs) {
    throw new Error('forge-bitbucket: mergePollIntervalMs must be no greater than maxMergePollMs')
  }

  const rawMethods = options.mergeMethods
  if (!Array.isArray(rawMethods) || rawMethods.length === 0) throw new Error('forge-bitbucket: mergeMethods must be a non-empty array')
  const mergeMethods = []
  for (const method of rawMethods) {
    if (!SUPPORTED_MERGE_METHODS.includes(method)) {
      throw new Error(`forge-bitbucket: mergeMethods contains unsupported method ${JSON.stringify(method)}`)
    }
    if (!mergeMethods.includes(method)) mergeMethods.push(method)
  }

  return {
    hosts,
    tokenEnv: options.tokenEnv.trim(),
    authMode: options.authMode,
    emailEnv: options.emailEnv.trim(),
    apiBaseUrl,
    timeoutMs: options.timeoutMs,
    maxOutputBytes: options.maxOutputBytes,
    maxFileBytes: options.maxFileBytes,
    snapshotBatchSize: options.snapshotBatchSize,
    maxConcurrentRequests: options.maxConcurrentRequests,
    maxChecksPages: options.maxChecksPages,
    maxDiffstatPages: options.maxDiffstatPages,
    maxHeadResults: options.maxHeadResults,
    maxReviewers: options.maxReviewers,
    maxCachedCommits: options.maxCachedCommits,
    maxMergePollMs: options.maxMergePollMs,
    mergePollIntervalMs: options.mergePollIntervalMs,
    mergeMethods,
  }
}

/**
 * Resolve the token from configuration or the environment. In `bearer` mode it is an OAuth 2.0
 * access token (or a repository/project/workspace access token); in `basic` mode it is an
 * Atlassian API token paired with the account email.
 *
 * The value is returned to the provider only and is never logged, placed in a URL, or included
 * in diagnostics.
 *
 * @param {Record<string, unknown>} [input] - raw provider configuration.
 * @param {string} [tokenEnv] - environment variable name, default `BITBUCKET_TOKEN`.
 * @returns {string} the token, or an empty string when none is configured.
 */
export function resolveToken(input = {}, tokenEnv = DEFAULT_CONFIG.tokenEnv) {
  const direct = typeof input.token === 'string' ? input.token.trim() : ''
  if (direct.length > 0) return direct
  const envName = typeof tokenEnv === 'string' && tokenEnv.trim().length > 0 ? tokenEnv.trim() : DEFAULT_CONFIG.tokenEnv
  const fromEnv = process.env[envName]
  return typeof fromEnv === 'string' ? fromEnv.trim() : ''
}

/**
 * Resolve the Atlassian account email for Basic authentication (API token mode).
 * @param {Record<string, unknown>} [input] - raw provider configuration.
 * @param {string} [emailEnv] - environment variable name, default `BITBUCKET_EMAIL`.
 * @returns {string} the email, or an empty string when none is configured.
 */
export function resolveEmail(input = {}, emailEnv = DEFAULT_CONFIG.emailEnv) {
  const direct = typeof input.email === 'string' ? input.email.trim() : ''
  if (direct.length > 0) return direct
  const envName = typeof emailEnv === 'string' && emailEnv.trim().length > 0 ? emailEnv.trim() : DEFAULT_CONFIG.emailEnv
  const fromEnv = process.env[envName]
  return typeof fromEnv === 'string' ? fromEnv.trim() : ''
}
