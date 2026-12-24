/**
 * Integration test against the real DeepSeek Harness 0.3.0-rc.3/rc.4 `ForgeService` and Cordis
 * runtime in a local checkout. The provider still talks only to the loopback mock server;
 * nothing is installed into a real profile and no checkout file is modified.
 */

import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import * as ForgeBitbucket from '../src/index.js'
import { MockBitbucketServer } from './mock-bitbucket.mjs'
import { SHAS, TOKEN } from './fixtures.mjs'
import { DSH_ROOT, dshAvailable, dshForgeVersion, loadDshForge } from './dsh-host.mjs'

const dsh = await loadDshForge()
const skipReason = dshAvailable ? false : `DSH checkout not found at ${DSH_ROOT}; set DSH_ROOT to run the real ForgeService integration test`

const repo = { forge: 'bitbucket', host: 'bitbucket.org', owner: 'acme', name: 'widgets' }
const ref = (number, repository = repo) => ({ repository, number })
const signal = () => new AbortController().signal

let server
let ctx

beforeEach(async () => {
  server = await new MockBitbucketServer().start()
  ctx = undefined
  delete process.env.DSH_FORGE_BITBUCKET_TEST_UNSET_TOKEN
  delete process.env.DSH_FORGE_BITBUCKET_TEST_UNSET_EMAIL
})

afterEach(async () => {
  await ctx?.fiber?.dispose?.()
  ctx = undefined
  await server?.close()
  server = undefined
})

/** Mount the real forge registry and this Cordis plugin against the mock Bitbucket API. */
async function mountPlugin(config = {}) {
  ctx = new dsh.Context()
  await ctx.plugin(dsh.ForgeService, { activeIntervalMs: 60_000, idleIntervalMs: 60_000, fetchTimeoutMs: 5000 })
  await ctx.plugin(ForgeBitbucket, {
    apiBaseUrl: server.apiBaseUrl,
    token: TOKEN,
    timeoutMs: 2000,
    ...config,
  })
  return ctx
}

describe('real DSH ForgeService integration (0.3.0-rc.3/rc.4)', { skip: skipReason }, () => {
  it('loads the checkout forge registry at 0.3.0-rc.3 or rc.4', () => {
    assert.match(dshForgeVersion ?? '', /^0\.4\.0-alpha\.1$/)
  })

  it('registers through Cordis, describes the family, and maps remotes, URLs, and keys', async () => {
    await mountPlugin({ hosts: ['bitbucket.org', 'bitbucket.example.test'] })

    assert.deepEqual(ctx.forge.describe('bitbucket'), {
      forge: 'bitbucket', label: 'Bitbucket', changeRequestNoun: 'pull-request',
    })
    assert.deepEqual(ctx.forge.repositoryFromRemote('git@bitbucket.org:acme/widgets.git'), repo)
    assert.deepEqual(ctx.forge.repositoryFromRemote('https://bitbucket.example.test/acme/widgets.git'), {
      forge: 'bitbucket', host: 'bitbucket.example.test', owner: 'acme', name: 'widgets',
    })
    assert.equal(ctx.forge.repositoryFromRemote('https://github.com/acme/widgets.git'), undefined)
    assert.deepEqual(ctx.forge.changeRequestFromUrl('https://bitbucket.org/acme/widgets/pull-requests/7/diff'), ref(7))
    assert.equal(ctx.forge.changeRequestUrl(ref(7)), 'https://bitbucket.org/acme/widgets/pull-requests/7')
    assert.equal(
      ctx.forge.fileUrl(ref(7), SHAS.pr7, 'docs/my file.md'),
      `https://bitbucket.org/acme/widgets/src/${SHAS.pr7}/docs/my%20file.md`,
    )
    assert.deepEqual(ctx.forge.viewerSources(), [])

    // Key parity with the registry's own implementation.
    for (const target of [
      ref(7),
      ref(42, { forge: 'bitbucket', host: 'BITBUCKET.ORG', owner: 'Acme', name: 'Widgets' }),
    ]) {
      assert.equal(ForgeBitbucket.changeRequestKey(target), dsh.changeRequestKey(target))
    }
  })

  it('polls through ctx.forge.watch and delivers the mapped snapshot', async () => {
    await mountPlugin()
    const target = ref(7)
    let unwatch
    const delivered = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no snapshot update delivered')), 10_000)
      unwatch = ctx.forge.watch(target, (update) => {
        clearTimeout(timer)
        resolve(update)
      }, { maxAgeMs: 0 })
    })
    try {
      assert.equal(delivered.key, dsh.changeRequestKey(target))
      assert.equal(delivered.key, ForgeBitbucket.changeRequestKey(target))
      assert.equal(typeof delivered.fetchedAt, 'number')
      assert.equal(delivered.snapshot.title, 'Add widgets demo')
      assert.equal(delivered.snapshot.state, 'open')
      assert.equal(delivered.snapshot.headSha, SHAS.pr7)
      assert.equal(delivered.snapshot.mergeReady, true)
      assert.equal(delivered.snapshot.checksRollup, 'pending')
      assert.deepEqual(ctx.forge.latest(target), delivered)
    } finally {
      unwatch?.()
    }
    assert.equal(server.requestsFor('GET', /\/pullrequests\/7$/).filter(entry => entry.query.fields).length, 1)
    assert.equal(server.requestsFor('GET', /\/commit\/aaaaaaaaaaaa$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/statuses$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/diffstat\/7$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/mergeability\/checks$/).length, 1)
  })

  it('delegates implemented reads and actions through ctx.forge', async () => {
    await mountPlugin()
    const signalNow = signal()

    assert.deepEqual(await ctx.forge.readiness({ forge: 'bitbucket', host: 'bitbucket.org' }, signalNow), {
      state: 'ready', message: null, signIn: null,
    })
    assert.deepEqual(await ctx.forge.findByHead(repo, 'feature/demo', signalNow), [ref(7), ref(14)])

    const patch = await ctx.forge.diff(ref(7), SHAS.pr7, signalNow)
    assert.equal(typeof patch, 'string')
    assert.match(patch, /^diff --git a\/src\/app\.js b\/src\/app\.js\n/)
    assert.equal(await ctx.forge.fileText(ref(7), SHAS.pr7, 'README.md', signalNow), '# Widgets\n\nDemo repository.\n')

    const description = await ctx.forge.readDescription(ref(7), signalNow)
    assert.equal(description.body, 'Adds a demo widget.\n\n- one\n- two')
    assert.deepEqual(description.labels, [])
    assert.deepEqual(description.images, {})

    const checks = await ctx.forge.fetchChecks(ref(7), signalNow)
    assert.equal(checks.checks.length, 3)
    assert.equal(checks.checksRollup, 'pending')

    assert.equal(await ctx.forge.markReady(ref(8), signalNow), undefined)
    assert.equal(server.pr('acme/widgets', 8).draft, false)
    assert.equal(await ctx.forge.merge(ref(7), { method: 'squash', headSha: SHAS.pr7 }, signalNow), undefined)
    assert.equal(server.pr('acme/widgets', 7).state, 'MERGED')
    assert.equal(JSON.stringify(server.requests).includes(TOKEN), false)
  })

  it('reports every omitted capability as unsupported or failed, never as implemented', async () => {
    await mountPlugin()
    const signalNow = signal()

    assert.deepEqual(await ctx.forge.readActivity(ref(7), signalNow), {
      code: 'unsupported', message: 'This provider does not read activity',
    })
    assert.deepEqual(await ctx.forge.readReview(ref(7), SHAS.pr7, signalNow), {
      code: 'unsupported', message: 'This provider does not support review reads',
    })
    assert.deepEqual(
      await ctx.forge.writeReview(ref(7), { headSha: SHAS.pr7, kind: 'reply', thread: 't1', body: 'hi', pending: false }, signalNow),
      { ok: false, code: 'unsupported', message: 'This provider does not support review writes' },
    )
    assert.deepEqual(
      await ctx.forge.submitReview(ref(7), {
        headSha: SHAS.pr7, kind: 'comment', comment: { path: 'README.md', side: 'R', startLine: 1, endLine: 1, body: 'hi' },
      }, signalNow),
      { ok: false, code: 'unsupported', message: 'This provider does not support review submission' },
    )
    assert.equal(await ctx.forge.commits(ref(7), signalNow), undefined)
    assert.deepEqual(await ctx.forge.compare(ref(7), SHAS.pr7Base, SHAS.pr7, signalNow), {
      code: 'unavailable', message: 'This provider does not read commits',
    })
    assert.deepEqual(await ctx.forge.mergeBase(ref(7), SHAS.pr7Base, SHAS.pr7, signalNow), {
      code: 'unsupported', message: 'This provider does not name merge bases',
    })
    assert.equal(await ctx.forge.viewedFiles(ref(7), SHAS.pr7, signalNow), undefined)
    assert.deepEqual(await ctx.forge.setViewed(ref(7), { path: 'README.md', viewed: true, headSha: SHAS.pr7 }, signalNow), {
      code: 'failed', message: 'This provider keeps no viewed marks',
    })
    assert.deepEqual(await ctx.forge.setAutoMerge(ref(7), { enabled: true, method: 'squash', headSha: SHAS.pr7 }, signalNow), {
      code: 'failed', message: 'This provider sets no automatic merge',
    })
    assert.deepEqual(await ctx.forge.changeState(ref(7), 'close', signalNow), {
      code: 'failed', message: 'This provider changes no state',
    })
    assert.deepEqual(await ctx.forge.addComment(ref(7), 'hello', signalNow), {
      code: 'failed', message: 'This provider adds no comments',
    })
    assert.deepEqual(await ctx.forge.rerunChecks(ref(7), { headSha: SHAS.pr7 }, signalNow), {
      code: 'failed', message: 'This provider reruns no checks',
    })
    assert.deepEqual(await ctx.forge.updateBranch(ref(7), { method: 'merge', headSha: SHAS.pr7 }, signalNow), {
      code: 'failed', message: 'This provider updates no branches',
    })
    assert.deepEqual(await ctx.forge.requestReviews(ref(7), { reviewers: [{ kind: 'user', login: 'reviewer-one' }] }, signalNow), {
      code: 'failed', message: 'This provider requests no reviews',
    })
    assert.deepEqual(await ctx.forge.reviewerCandidates(ref(7), 'review', signalNow), {
      code: 'unsupported', message: 'This provider requests no reviews',
    })
    assert.deepEqual(
      await ctx.forge.listForViewer('bitbucket', {
        host: 'bitbucket.org', filter: 'authored', repository: null, limit: 10, state: 'open', order: 'updated', author: null,
      }, signalNow),
      { code: 'unsupported', message: 'This provider does not read viewer lists' },
    )
    assert.deepEqual(await ctx.forge.countForViewer('bitbucket', 'bitbucket.org', signalNow), {
      code: 'unsupported', message: 'This provider does not read viewer lists',
    })
  })

  it('unregisters the provider when its plugin fiber is disposed', async () => {
    const context = await mountPlugin()
    const forge = context.forge
    assert.ok(forge.repositoryFromRemote('https://bitbucket.org/acme/widgets.git'))
    assert.equal(forge.describe('bitbucket').label, 'Bitbucket')

    await context.fiber.dispose()
    ctx = undefined

    assert.equal(forge.repositoryFromRemote('https://bitbucket.org/acme/widgets.git'), undefined)
    assert.equal(forge.describe('bitbucket'), undefined)
  })

  it('validates plugin configuration before registering', async () => {
    ctx = new dsh.Context()
    await ctx.plugin(dsh.ForgeService, { activeIntervalMs: 60_000, idleIntervalMs: 60_000 })

    await assert.rejects(async () => { await ctx.plugin(ForgeBitbucket, { hosts: [] }) }, /hosts must be a non-empty array/)
    await assert.rejects(async () => { await ctx.plugin(ForgeBitbucket, { timeoutMs: 0 }) }, /timeoutMs must be a positive integer/)
    await assert.rejects(async () => { await ctx.plugin(ForgeBitbucket, { authMode: 'app-password' }) }, /authMode must be one of/)
    await assert.rejects(
      async () => {
        await ctx.plugin(ForgeBitbucket, {
          authMode: 'basic', token: TOKEN, emailEnv: 'DSH_FORGE_BITBUCKET_TEST_UNSET_EMAIL',
        })
      },
      /basic auth requires an Atlassian account email/,
    )
    assert.equal(ctx.forge.describe('bitbucket'), undefined)
  })

  it('mounts without a token for public reads and reports readiness as unauthenticated', async () => {
    await mountPlugin({ token: '', tokenEnv: 'DSH_FORGE_BITBUCKET_TEST_UNSET_TOKEN' })
    const signalNow = signal()
    assert.deepEqual(await ctx.forge.readiness({ forge: 'bitbucket', host: 'bitbucket.org' }, signalNow), {
      state: 'unauthenticated',
      message: 'No Bitbucket access token is configured; set config.token or the tokenEnv environment variable (default BITBUCKET_TOKEN).',
      signIn: null,
    })
    assert.equal(server.requestsFor('GET', '/user').length, 0)
    let unwatch
    const update = await new Promise((resolve) => {
      unwatch = ctx.forge.watch(ref(7), (value) => {
        unwatch?.()
        resolve(value)
      }, { maxAgeMs: 0 })
    })
    assert.equal(update.snapshot.title, 'Add widgets demo')
    assert.equal(server.requests[0].auth, 'none')
  })
})
