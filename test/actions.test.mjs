import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { BitbucketProvider, changeRequestKey, resolveEmail, resolveToken } from '../src/index.js'
import { EMAIL, MockBitbucketServer, TOKEN } from './mock-bitbucket.mjs'
import { SHAS, short } from './fixtures.mjs'

const repo = { forge: 'bitbucket', host: 'bitbucket.org', owner: 'acme', name: 'widgets' }
const ref = (number, repository = repo) => ({ repository, number })
const signal = () => new AbortController().signal
const errorBody = message => ({ type: 'error', error: { message } })

let server
let provider

beforeEach(async () => {
  server = await new MockBitbucketServer().start()
  provider = new BitbucketProvider({ apiBaseUrl: server.apiBaseUrl, token: TOKEN, timeoutMs: 2000 })
})

afterEach(async () => {
  await server?.close()
  server = undefined
  provider = undefined
  delete process.env.DSH_FORGE_BITBUCKET_TEST_TOKEN
  delete process.env.DSH_FORGE_BITBUCKET_TEST_EMAIL
  delete process.env.DSH_FORGE_BITBUCKET_TEST_UNSET_EMAIL
})

describe('BitbucketProvider actions', () => {
  it('marks a draft ready through PUT and leaves ready requests alone', async () => {
    assert.equal(await provider.markReady(ref(8), signal()), undefined)
    assert.equal(server.pr('acme/widgets', 8).draft, false)
    const puts = server.requestsFor('PUT', /\/pullrequests\/8$/)
    assert.equal(puts.length, 1)
    assert.deepEqual(puts[0].body, { draft: false })
    assert.equal(puts[0].auth, 'bearer')
    assert.equal(await provider.markReady(ref(8), signal()), undefined)
    assert.equal(server.requestsFor('PUT', /\/pullrequests\/8$/).length, 1)
    assert.equal(await provider.markReady(ref(7), signal()), undefined)
    assert.equal(server.requestsFor('PUT', /\/pullrequests\/7$/).length, 0)
  })

  it('refuses markReady on a non-open request and without credentials', async () => {
    const merged = await provider.markReady(ref(9), signal())
    assert.equal(merged.code, 'failed')
    assert.match(merged.message, /not open/)
    assert.equal(server.requestsFor('PUT', /\/pullrequests\/9$/).length, 0)
    const anon = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, token: '', tokenEnv: 'DSH_FORGE_BITBUCKET_TEST_UNSET_TOKEN', timeoutMs: 2000,
    })
    const before = server.requests.length
    assert.deepEqual(await anon.markReady(ref(8), signal()), {
      code: 'unauthenticated', message: 'No Bitbucket access token is configured',
    })
    assert.equal(server.requests.length, before)
  })

  it('merges only when the head still matches and uses the destination branch strategy', async () => {
    assert.equal(await provider.merge(ref(7), { method: 'squash', headSha: SHAS.pr7 }, signal()), undefined)
    assert.equal(server.pr('acme/widgets', 7).state, 'MERGED')
    const posted = server.requestsFor('POST', /\/pullrequests\/7\/merge$/)
    assert.equal(posted.length, 1)
    assert.equal(posted[0].auth, 'bearer')
    assert.deepEqual(posted[0].body, { type: 'pullrequest_merge_parameters', merge_strategy: 'squash' })
    assert.match(
      server.requests.find(entry => entry.method === 'GET' && entry.path.endsWith('/pullrequests/7') && entry.query.fields).query.fields,
      /\+destination\.branch\.merge_strategies/,
    )

    // Merged already at the confirmed head: idempotent, no write.
    assert.equal(await provider.merge(ref(9), { method: 'merge', headSha: SHAS.pr9 }, signal()), undefined)
    assert.equal(server.requestsFor('POST', /\/pullrequests\/9\/merge$/).length, 0)
  })

  it('maps DSH rebase to fast_forward when that is the destination branch strategy', async () => {
    assert.equal(await provider.merge(ref(12), { method: 'rebase', headSha: SHAS.pr12 }, signal()), undefined)
    assert.equal(server.requestsFor('POST', /\/pullrequests\/12\/merge$/)[0].body.merge_strategy, 'fast_forward')
    assert.equal(server.pr('acme/widgets', 12).state, 'MERGED')
  })

  it('reports stale without writing when the head moved', async () => {
    server.pr('acme/widgets', 7).source.commit.hash = short(SHAS.moved)
    const result = await provider.merge(ref(7), { method: 'merge', headSha: SHAS.pr7 }, signal())
    assert.equal(result.code, 'stale')
    assert.match(result.message, /head moved from/)
    assert.equal(server.requestsFor('POST', /\/merge$/).length, 0)
    assert.equal(server.pr('acme/widgets', 7).state, 'OPEN')
  })

  it('maps a conflict refusal and reconciles ambiguous merges with a read', async () => {
    server.mergeBehavior = 'conflict'
    const conflict = await provider.merge(ref(7), { method: 'squash', headSha: SHAS.pr7 }, signal())
    assert.equal(conflict.code, 'failed')
    assert.match(conflict.message, /conflicts/)
    assert.equal(server.pr('acme/widgets', 7).state, 'OPEN')

    server.mergeBehavior = 'server-error-merged'
    assert.equal(await provider.merge(ref(7), { method: 'squash', headSha: SHAS.pr7 }, signal()), undefined)
    assert.equal(server.pr('acme/widgets', 7).state, 'MERGED')

    server.mergeBehavior = 'server-error'
    const unknown = await provider.merge(ref(14), { method: 'merge', headSha: SHAS.pr14 }, signal())
    assert.equal(unknown.code, 'unknown')
    assert.equal(server.pr('acme/widgets', 14).state, 'OPEN')
  })

  it('polls a 202 merge task to completion', async () => {
    const polling = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, token: TOKEN, timeoutMs: 2000, maxMergePollMs: 2000, mergePollIntervalMs: 10,
    })
    server.mergeBehavior = 'async'
    const result = await polling.merge(ref(7), { method: 'merge', headSha: SHAS.pr7 }, signal())
    assert.equal(result, undefined)
    assert.equal(server.pr('acme/widgets', 7).state, 'MERGED')
    assert.equal(server.taskPolls, 2)
    assert.equal(server.requestsFor('GET', /\/merge\/task-status\/task-7$/).length, 2)
    assert.equal(server.requestsFor('POST', /\/pullrequests\/7\/merge$/)[0].status, 202)
  })

  it('refuses unsupported, disabled, and branch-incompatible merge methods without writing', async () => {
    const unsupported = await provider.merge(ref(7), { method: 'fast-forward', headSha: SHAS.pr7 }, signal())
    assert.equal(unsupported.code, 'failed')
    assert.match(unsupported.message, /does not support merge method/)
    const limited = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, token: TOKEN, timeoutMs: 2000, mergeMethods: ['merge'],
    })
    const disabled = await limited.merge(ref(7), { method: 'squash', headSha: SHAS.pr7 }, signal())
    assert.equal(disabled.code, 'failed')
    assert.match(disabled.message, /not enabled/)
    const incompatible = await provider.merge(ref(12), { method: 'merge', headSha: SHAS.pr12 }, signal())
    assert.equal(incompatible.code, 'failed')
    assert.match(incompatible.message, /does not accept a merge strategy/)
    const anon = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, token: '', tokenEnv: 'DSH_FORGE_BITBUCKET_TEST_UNSET_TOKEN', timeoutMs: 2000,
    })
    assert.deepEqual(await anon.merge(ref(7), { method: 'merge', headSha: SHAS.pr7 }, signal()), {
      code: 'unauthenticated', message: 'No Bitbucket access token is configured',
    })
    await assert.rejects(provider.merge(ref(7), { method: 'merge', headSha: short(SHAS.pr7) }, signal()), /invalid head commit/)
    assert.equal(server.requestsFor('POST', /\/merge$/).length, 0)
  })
})

describe('BitbucketProvider authentication, configuration, and cancellation', () => {
  it('supports Basic auth with an Atlassian email and API token without leaking credentials', async () => {
    const basic = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, authMode: 'basic', email: EMAIL, token: TOKEN, timeoutMs: 2000,
    })
    const snapshot = (await basic.fetch([ref(7)], signal())).get(changeRequestKey(ref(7)))
    assert.equal(snapshot.title, 'Add widgets demo')
    assert.ok(server.requests.every(entry => entry.auth === 'basic'))
    const logged = JSON.stringify(server.requests)
    assert.equal(logged.includes(TOKEN), false)
    assert.equal(logged.includes(EMAIL), false)
    assert.equal(logged.includes(Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')), false)
    assert.deepEqual(await basic.readiness('bitbucket.org', signal()), { state: 'ready', message: null, signIn: null })
  })

  it('rejects Basic auth without an email and keeps credentials off enumerable properties', () => {
    delete process.env.DSH_FORGE_BITBUCKET_TEST_UNSET_EMAIL
    assert.throws(
      () => new BitbucketProvider({ authMode: 'basic', token: TOKEN, emailEnv: 'DSH_FORGE_BITBUCKET_TEST_UNSET_EMAIL' }),
      /basic auth requires an Atlassian account email/,
    )
    assert.equal(JSON.stringify(provider).includes(TOKEN), false)
    assert.equal(JSON.stringify(provider).includes(EMAIL), false)
    assert.equal(/token|email/i.test(Object.keys(provider).join(',')), false)
  })

  it('validates configuration before using it', () => {
    for (const [config, pattern] of [
      [{ hosts: [] }, /hosts must be a non-empty array/],
      [{ hosts: ['not a host'] }, /hosts contains an invalid host name/],
      [{ timeoutMs: 0 }, /timeoutMs must be a positive integer/],
      [{ authMode: 'app-password' }, /authMode must be one of bearer, basic/],
      [{ mergeMethods: ['fast-forward'] }, /mergeMethods contains unsupported method/],
      [{ mergeMethods: [] }, /mergeMethods must be a non-empty array/],
      [{ maxHeadResults: 101 }, /maxHeadResults must be no greater than 100/],
      [{ tokenEnv: '  ' }, /tokenEnv must be a non-empty environment variable name/],
      [{ email: 42 }, /email must be a string/],
      [{ token: 42 }, /token must be a string/],
      [{ apiBaseUrl: 'ftp://example.test' }, /apiBaseUrl must use http or https/],
    ]) {
      assert.throws(() => new BitbucketProvider(config), pattern, JSON.stringify(config))
    }
  })

  it('reads a token from a custom environment variable and sends it as Bearer only', async () => {
    process.env.DSH_FORGE_BITBUCKET_TEST_TOKEN = TOKEN
    const fromEnv = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, tokenEnv: 'DSH_FORGE_BITBUCKET_TEST_TOKEN', timeoutMs: 2000,
    })
    assert.equal(resolveToken({}, 'DSH_FORGE_BITBUCKET_TEST_TOKEN'), TOKEN)
    assert.equal(resolveEmail({}, 'DSH_FORGE_BITBUCKET_TEST_UNSET_EMAIL'), '')
    const snapshot = (await fromEnv.fetch([ref(7)], signal())).get(changeRequestKey(ref(7)))
    assert.equal(snapshot.title, 'Add widgets demo')
    assert.ok(server.requests.every(entry => entry.auth === 'bearer'))
    assert.ok(server.requests.every(entry => !('access_token' in entry.query)))
  })

  it('redacts the token from Bitbucket error messages', async () => {
    server.failNext('GET', /\/pullrequests\/7$/, {
      status: 401, body: errorBody(`rejected token ${TOKEN}`),
    })
    const failure = (await provider.fetch([ref(7)], signal())).get(changeRequestKey(ref(7)))
    assert.equal(failure.code, 'unauthenticated')
    assert.equal(failure.message.includes(TOKEN), false)
    assert.match(failure.message, /\[redacted\]/)
  })

  it('aborts an in-flight fetch promptly with the caller reason', async () => {
    server.delayNext('GET', /\/pullrequests\/7$/, 500)
    const controller = new AbortController()
    const reason = new Error('stop now')
    const promise = provider.fetch([ref(7)], controller.signal)
    setTimeout(() => controller.abort(reason), 25)
    await assert.rejects(promise, error => error === reason)
  })

  it('rejects a pre-aborted signal without sending a request', async () => {
    const controller = new AbortController()
    controller.abort(new Error('already aborted'))
    const before = server.requests.length
    await assert.rejects(provider.fetch([ref(7)], controller.signal), /already aborted/)
    assert.equal(server.requests.length, before)
  })
})
