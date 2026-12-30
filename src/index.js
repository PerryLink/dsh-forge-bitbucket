/**
 * Cordis plugin entry and library exports for `dsh-forge-bitbucket`.
 *
 * As a library:
 *   import { BitbucketProvider } from 'dsh-forge-bitbucket'
 *   ctx.forge.register(new BitbucketProvider({ hosts: ['bitbucket.org'], tokenEnv: 'BITBUCKET_TOKEN' }))
 *
 * As a DSH plugin (Cordis row `name: dsh-forge-bitbucket`), this module registers a Bitbucket
 * provider with the `forge` service and unregisters it when its fiber is disposed.
 */

import { BitbucketProvider } from './provider.js'

export { BitbucketProvider }
export { AUTH_MODES, DEFAULT_CONFIG, SUPPORTED_MERGE_METHODS, resolveEmail, resolveOptions, resolveToken } from './config.js'
export { changeRequestKey, FORGE } from './keys.js'
export {
  checkedRepository, checkedRepositoryParts, encodePath, encodeSegment, isCommit, isHost, isObjectName, isSegment,
  parseChangeRequestUrl, parseRemoteUrl,
} from './urls.js'
export {
  checkStateOf, checksOf, concreteMergeStrategy, descriptionFromBitbucket, loginOf, mergeMethodsOf, reviewDecisionOf,
  reviewersOf, rollupOf, snapshotFromBitbucket, stateOf, sumDiffstat, verdictOf,
} from './mapping.js'
export { BitbucketClient, BitbucketHttpError, DEFAULT_API_BASE_URL, sanitizeDiagnostic } from './http.js'

/** Cordis plugin name. */
export const name = 'forge-bitbucket'

/** Cordis service dependency: the forge registry must be present. */
export const inject = ['forge']

/**
 * Register the Bitbucket Cloud provider with `ctx.forge` as an effect on this plugin's fiber.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - Cordis context with the `forge` service.
 * @param {Record<string, any>} [config] - provider options; see README for the full list.
 * @returns {void}
 */
export function apply(ctx, config = {}) {
  const fiber = ctx?.fiber
  if (fiber?.isDisposed || fiber?.signal?.aborted) return
  const provider = new BitbucketProvider(config)
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => {
      const dispose = ctx.forge.register(provider)
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    }, 'forge-bitbucket: provider')
  } else {
    ctx.forge.register(provider)
  }
}
