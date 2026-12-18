/** Canonical change-request identity, pinned to the DSH 0.3.0-rc.3/rc.4 forge registry. */

/** Forge family name stored in every repository this provider returns. */
export const FORGE = 'bitbucket'

/**
 * Build the canonical identity of a change request.
 *
 * This mirrors `changeRequestKey` in `@deepseek-ai/dsh-experimental-forge` 0.3.0-rc.3 and
 * 0.3.0-rc.4: `<forge>:<host>/<owner>/<name>#<number>`, lowercased. The integration test
 * compares this function with the registry's own implementation when a DSH checkout is present.
 *
 * @param {{ repository: { forge: string, host: string, owner: string, name: string }, number: number }} ref
 * @returns {string}
 */
export function changeRequestKey(ref) {
  const { forge, host, owner, name } = ref.repository
  return `${forge}:${host}/${owner}/${name}#${ref.number}`.toLowerCase()
}
