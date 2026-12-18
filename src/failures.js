/** Map Bitbucket client errors onto DSH forge read and action failures. */

import { BitbucketHttpError } from './http.js'

/** Wrap an unknown error as an ordinary `Error` for diagnostics. */
function asError(error) {
  return error instanceof Error ? error : new Error(String(error))
}

/**
 * Map a failed read onto a `ForgeFailure`. Aborts are rethrown so the caller can rethrow
 * `signal.reason` (the registry treats a rejected read as that batch's `unavailable` failure).
 *
 * @param {unknown} error
 * @returns {{ code: 'not-found' | 'unauthenticated' | 'too-large' | 'stale' | 'rate-limited' | 'unsupported' | 'tool-missing' | 'unavailable', message: string }}
 */
export function readFailure(error) {
  if (error instanceof BitbucketHttpError) {
    if (error.kind === 'aborted') throw error
    if (error.kind === 'too-large' || error.status === 555) return { code: 'too-large', message: error.message }
    if (error.rateLimited || error.status === 429) return { code: 'rate-limited', message: error.message }
    if (error.status === 401 || error.status === 403) return { code: 'unauthenticated', message: error.message }
    if (error.status === 404) return { code: 'not-found', message: error.message }
    if (error.status === 413) return { code: 'too-large', message: error.message }
    return { code: 'unavailable', message: error.message }
  }
  return { code: 'unavailable', message: asError(error).message }
}

/**
 * Map a failed read that precedes a write onto a `ForgeActionFailure`: nothing was changed on the
 * host yet, so the outcome is never `unknown`; a missing or rejected credential is `unauthenticated`.
 *
 * @param {unknown} error
 * @returns {{ code: 'unauthenticated' | 'stale' | 'failed' | 'unknown', message: string }}
 */
export function preWriteFailure(error) {
  if (error instanceof BitbucketHttpError) {
    if (error.kind === 'aborted') throw error
    if (error.status === 401 || (error.status === 403 && !error.rateLimited)) {
      return { code: 'unauthenticated', message: error.message }
    }
    return { code: 'failed', message: error.message }
  }
  return { code: 'failed', message: asError(error).message }
}

/**
 * Map a failed write onto a `ForgeActionFailure`. A refusal is `failed`; a timeout, network
 * failure, 5xx answer, 555 merge timeout, or unparseable answer leaves the outcome unknown,
 * since the request may have reached Bitbucket and applied. Callers reconcile such outcomes
 * with a read where they can.
 *
 * @param {unknown} error
 * @returns {{ code: 'unauthenticated' | 'stale' | 'failed' | 'unknown', message: string }}
 */
export function writeFailure(error) {
  if (error instanceof BitbucketHttpError) {
    if (error.kind === 'aborted') throw error
    if (error.status === 401) return { code: 'unauthenticated', message: error.message }
    if (error.kind === 'timeout' || error.kind === 'network' || error.kind === 'parse' || error.kind === 'too-large' || error.ambiguous) {
      return { code: 'unknown', message: error.message }
    }
    return { code: 'failed', message: error.message }
  }
  return { code: 'unknown', message: asError(error).message }
}
