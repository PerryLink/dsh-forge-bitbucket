/** Locate a local DSH 0.3.0-rc.3/rc.4 checkout for the real `ForgeService` integration test. */

import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Checkout used by default; override with `DSH_ROOT` on another machine. */
export const DSH_ROOT = process.env.DSH_ROOT ?? '/home/yy/deepseek-harness'

/** Built forge registry module in the checkout. */
export const FORGE_LIB = join(DSH_ROOT, 'packages/experimental/forge/lib/index.js')

/** Whether the checkout's built forge registry is present. */
export const dshAvailable = existsSync(FORGE_LIB)

/** Version of the forge package in the checkout, when readable. */
export const dshForgeVersion = (() => {
  try {
    return JSON.parse(readFileSync(join(DSH_ROOT, 'packages/experimental/forge/package.json'), 'utf8')).version
  } catch {
    return undefined
  }
})()

/**
 * Load the checkout's Cordis and compiled `ForgeService` without installing anything and without
 * modifying the checkout. The Cordis module is resolved from the forge package so it is the same
 * module instance the compiled service imports.
 *
 * @returns {Promise<{ Context: any, ForgeService: any, changeRequestKey: (ref: any) => string } | undefined>}
 */
export async function loadDshForge() {
  if (!dshAvailable) return undefined
  const require = createRequire(FORGE_LIB)
  const cordisPath = require.resolve('@deepseek-ai/cordis')
  const [{ Context }, forgeModule] = await Promise.all([
    import(pathToFileURL(cordisPath).href),
    import(pathToFileURL(FORGE_LIB).href),
  ])
  return { Context, ForgeService: forgeModule.default, changeRequestKey: forgeModule.changeRequestKey }
}
