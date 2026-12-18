import { afterEach, beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { BitbucketProvider, changeRequestKey } from '../src/index.js'
import { EMAIL, MockBitbucketServer, TOKEN } from './mock-bitbucket.mjs'
import { SHAS, makeStatus, short } from './fixtures.mjs'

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
})

describe('BitbucketProvider.fetch snapshots', () => {
  it('maps an open, ready pull request with checks, reviewers, diffstat, and mergeability', async () => {
    const map = await provider.fetch([ref(7)], signal())
    assert.equal(map.size, 1)
    const key = changeRequestKey(ref(7))
    assert.deepEqual([...map.keys()], [key])
    assert.equal(key, 'bitbucket:bitbucket.org/acme/widgets#7')
    const snapshot = map.get(key)
    assert.equal(snapshot.url, 'https://bitbucket.org/acme/widgets/pull-requests/7')
    assert.equal(snapshot.title, 'Add widgets demo')
    assert.equal(snapshot.state, 'open')
    assert.equal(snapshot.draft, false)
    assert.equal(snapshot.author, 'widget-maker')
    assert.equal(snapshot.headBranch, 'feature/demo')
    assert.equal(snapshot.headSha, SHAS.pr7)
    assert.equal(snapshot.baseBranch, 'main')
    assert.equal(snapshot.additions, 5)
    assert.equal(snapshot.deletions, 1)
    assert.equal(snapshot.mergeability, 'mergeable')
    assert.equal(snapshot.mergeReady, true)
    assert.deepEqual(snapshot.mergeMethods, ['merge', 'squash', 'rebase'])
    assert.deepEqual(snapshot.branchUpdates, [])
    assert.equal(snapshot.reviewDecision, 'approved')
    assert.deepEqual(snapshot.reviewers, [
      {
        kind: 'user', login: 'reviewer-one', avatarUrl: 'https://avatar.example.test/reviewer-one.png',
        requested: true, codeOwner: false, verdict: 'approved', reviewedSha: null,
      },
      {
        kind: 'user', login: 'reviewer-two', avatarUrl: 'https://avatar.example.test/reviewer-two.png',
        requested: true, codeOwner: false, verdict: 'approved', reviewedSha: null,
      },
    ])
    assert.equal(snapshot.reviewersTruncated, false)
    assert.equal(snapshot.canRequestReviews, false)
    assert.deepEqual(snapshot.checks.map(check => [check.name, check.state, check.url, check.workflow, check.rerun]), [
      ['build', 'success', 'https://ci.example.test/build-1', null, null],
      ['unit tests', 'failure', 'https://ci.example.test/tests/1', null, null],
      ['lint', 'pending', 'https://ci.example.test/lint/1', null, null],
    ])
    assert.equal(snapshot.checks[0].startedAt, '2026-12-14T08:00:00.000000+00:00')
    assert.equal(snapshot.checks[0].completedAt, '2026-12-14T08:05:00.000000+00:00')
    assert.equal(snapshot.checks[2].completedAt, null)
    assert.equal(snapshot.checksRollup, 'pending')
    assert.equal(snapshot.checksTruncated, false)
    assert.equal(snapshot.canRerunChecks, false)
    assert.equal(snapshot.unresolvedThreads, 0)
    assert.equal(snapshot.threadsTruncated, false)
    assert.deepEqual(snapshot.closingIssues, [])
    assert.equal(snapshot.closingIssuesTruncated, false)
    assert.equal(snapshot.updatedAt, '2026-12-14T10:00:00.000000+00:00')
    assert.equal(snapshot.closedAt, null)
    assert.equal('stateChanges' in snapshot, false)
    assert.equal('autoMerge' in snapshot, false)
    assert.equal('baseSha' in snapshot, false)

    const paths = server.requests.map(entry => `${entry.method} ${entry.path}`)
    assert.equal(paths[0], 'GET /repositories/acme/widgets/pullrequests/7')
    assert.ok(paths.includes('GET /repositories/acme/widgets/commit/aaaaaaaaaaaa'))
    assert.ok(paths.includes(`GET /repositories/acme/widgets/commit/${SHAS.pr7}/statuses`))
    assert.ok(paths.includes('GET /repositories/acme/widgets/diffstat/7'))
    assert.ok(paths.includes('GET /repositories/acme/widgets/pullrequests/7/mergeability/checks'))
    const detail = server.requests.find(entry => entry.method === 'GET' && entry.path.endsWith('/pullrequests/7') && entry.query.fields)
    assert.match(detail.query.fields, /\+closed_on/)
    assert.match(detail.query.fields, /\+destination\.branch\.merge_strategies/)
    assert.match(detail.query.fields, /\+destination\.branch\.default_merge_strategy/)
    assert.equal(server.requests.find(entry => entry.path.endsWith('/statuses')).query.pagelen, '100')
    assert.equal(server.requests.find(entry => entry.path.endsWith('/diffstat/7')).query.pagelen, '100')
    for (const entry of server.requests) {
      assert.equal(entry.auth, 'bearer')
      assert.equal('access_token' in entry.query, false)
    }
    assert.equal(JSON.stringify(server.requests).includes(TOKEN), false)
  })

  it('maps a draft, conflicting pull request with truncated reviewers and passing checks', async () => {
    const slim = new BitbucketProvider({ apiBaseUrl: server.apiBaseUrl, token: TOKEN, timeoutMs: 2000, maxReviewers: 1 })
    const snapshot = (await slim.fetch([ref(8)], signal())).get(changeRequestKey(ref(8)))
    assert.equal(snapshot.state, 'open')
    assert.equal(snapshot.draft, true)
    assert.equal(snapshot.mergeability, 'conflicting')
    assert.equal(snapshot.mergeReady, false)
    assert.deepEqual(snapshot.mergeMethods, ['squash'])
    assert.equal(snapshot.reviewDecision, 'changes-requested')
    assert.equal(snapshot.reviewers.length, 1)
    assert.equal(snapshot.reviewers[0].login, 'reviewer-one')
    assert.equal(snapshot.reviewersTruncated, true)
    assert.deepEqual(snapshot.checks.map(check => check.state), ['success', 'success'])
    assert.equal(snapshot.checksRollup, 'success')
    assert.equal(snapshot.checksTruncated, false)
    assert.equal(snapshot.additions, 1)
    assert.equal(snapshot.deletions, 0)
    assert.equal(snapshot.closedAt, null)
    assert.equal(snapshot.updatedAt, '2026-12-13T10:00:00.000000+00:00')
  })

  it('maps merged and closed pull requests and reads closed_on through the fields parameter', async () => {
    const map = await provider.fetch([ref(9), ref(10)], signal())
    const merged = map.get(changeRequestKey(ref(9)))
    assert.equal(merged.state, 'merged')
    assert.equal(merged.draft, false)
    assert.equal(merged.mergeability, 'unknown')
    assert.equal(merged.mergeReady, false)
    assert.equal(merged.closedAt, '2026-12-12T12:00:00.000000+00:00')
    assert.equal(merged.checksRollup, 'success')
    assert.equal(merged.additions, 2)
    assert.equal(merged.deletions, 1)
    assert.equal(merged.headSha, SHAS.pr9)

    const closed = map.get(changeRequestKey(ref(10)))
    assert.equal(closed.state, 'closed')
    assert.equal(closed.mergeability, 'unknown')
    assert.equal(closed.mergeReady, false)
    assert.equal(closed.closedAt, '2026-12-11T11:00:00.000000+00:00')
    assert.deepEqual(closed.checks, [])
    assert.equal(closed.checksRollup, 'none')
    assert.equal(closed.additions, 0)
    assert.equal(closed.deletions, 0)
    assert.deepEqual(closed.reviewers, [])
    assert.equal(closed.reviewDecision, 'none')
    for (const entry of server.requests.filter(request => /\/pullrequests\/\d+$/.test(request.path))) {
      assert.match(entry.query.fields, /\+closed_on/)
    }
  })

  it('returns one result per ref and isolates missing, invalid, unserved, and failing pull requests', async () => {
    const unserved = ref(1, { forge: 'bitbucket', host: 'github.com', owner: 'acme', name: 'widgets' })
    const invalid = { repository: repo, number: 0 }
    const map = await provider.fetch([ref(7), ref(999), ref(8), unserved, invalid], signal())
    assert.equal(map.size, 5)
    assert.equal(map.get(changeRequestKey(ref(7))).title, 'Add widgets demo')
    assert.equal(map.get(changeRequestKey(ref(8))).draft, true)
    assert.deepEqual(map.get(changeRequestKey(ref(999))), { code: 'not-found', message: 'Pull request not found' })
    assert.deepEqual(map.get(changeRequestKey(unserved)), {
      code: 'unavailable', message: 'forge-bitbucket: host "github.com" is not configured',
    })
    assert.equal(map.get(changeRequestKey(invalid)).code, 'unavailable')
    assert.match(map.get(changeRequestKey(invalid)).message, /invalid pull request number 0/)
    assert.equal(server.requestsFor('GET', /\/pullrequests\/999\/statuses$/).length, 0)

    server.failNext('GET', /\/pullrequests\/8$/, { status: 500, body: errorBody('snapshot failed') })
    const partial = await provider.fetch([ref(7), ref(8)], signal())
    assert.equal(partial.get(changeRequestKey(ref(7))).title, 'Add widgets demo')
    assert.deepEqual(partial.get(changeRequestKey(ref(8))), { code: 'unavailable', message: 'snapshot failed' })
  })

  it('reads all commit status pages through fetchChecks and truncates the polling preview', async () => {
    const many = Array.from({ length: 105 }, (_, index) => makeStatus(`key-${index + 1}`, `check-${index + 1}`, 'SUCCESSFUL', {
      url: `https://ci.example.test/check/${index + 1}`,
    }))
    server.statuses[`acme/widgets#${SHAS.pr7}`] = many

    const preview = (await provider.fetch([ref(7)], signal())).get(changeRequestKey(ref(7)))
    assert.equal(preview.checks.length, 100)
    assert.equal(preview.checksTruncated, true)
    assert.equal(preview.checksRollup, 'success')
    assert.equal(server.requestsFor('GET', /\/statuses$/).length, 1)

    const complete = await provider.fetchChecks(ref(7), signal())
    assert.equal(complete.checks.length, 105)
    assert.equal(complete.checksTruncated, false)
    assert.equal(complete.checksRollup, 'success')
    assert.equal(server.requestsFor('GET', /\/statuses$/).length, 3)
  })

  it('falls back to unknown mergeability when the mergeability endpoint fails', async () => {
    server.failNext('GET', /\/mergeability\/checks$/, { status: 500, body: errorBody('mergeability unavailable') })
    const snapshot = (await provider.fetch([ref(7)], signal())).get(changeRequestKey(ref(7)))
    assert.equal(snapshot.title, 'Add widgets demo')
    assert.equal(snapshot.mergeability, 'unknown')
    assert.equal(snapshot.mergeReady, false)
    assert.equal(snapshot.checksRollup, 'pending')
  })
})

describe('BitbucketProvider reads', () => {
  it('returns the pinned patch of a head and reports stale and oversized diffs', async () => {
    const patch = await provider.diff(ref(7), SHAS.pr7, signal())
    assert.match(patch, /^diff --git a\/src\/app\.js b\/src\/app\.js\n/)
    assert.equal(server.requestsFor('GET', /\/diff\/7$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/pullrequests\/7\/diff$/).length, 0)

    server.failNext('GET', /\/diff\/7$/, { status: 555, body: errorBody('Diff too large') })
    const tooLarge = await provider.diff(ref(7), SHAS.pr7, signal())
    assert.deepEqual(tooLarge, { code: 'too-large', message: 'Diff too large' })

    server.pr('acme/widgets', 7).source.commit.hash = short(SHAS.moved)
    const stale = await provider.diff(ref(7), SHAS.pr7, signal())
    assert.equal(stale.code, 'stale')
    assert.match(stale.message, /head moved from/)

    await assert.rejects(provider.diff(ref(7), short(SHAS.pr7), signal()), /invalid head commit/)
    await assert.rejects(provider.diff(ref(7), SHAS.pr7, signal(), short(SHAS.pr7)), /invalid base commit/)
  })

  it('reads file contents, rejects directories, and enforces the file size limit', async () => {
    const small = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, token: TOKEN, timeoutMs: 2000, maxFileBytes: 1024,
    })
    assert.equal(await small.fileText(ref(7), SHAS.pr7, 'README.md', signal()), '# Widgets\n\nDemo repository.\n')
    assert.equal(await small.fileText(ref(7), SHAS.pr7, 'src/app.js', signal()), 'export const app = true\n')
    assert.deepEqual(await small.fileText(ref(7), SHAS.pr7, 'docs', signal()), {
      code: 'not-found', message: 'Bitbucket path "docs" is a commit_directory, not a file',
    })
    assert.deepEqual(await small.fileText(ref(7), SHAS.pr7, 'big.txt', signal()), {
      code: 'too-large', message: 'file "big.txt" exceeds the 1024-byte limit',
    })
    assert.equal((await small.fileText(ref(7), SHAS.pr7, 'missing.txt', signal())).code, 'not-found')
    const unsafe = await small.fileText(ref(7), SHAS.pr7, '../secret', signal())
    assert.equal(unsafe.code, 'not-found')
    assert.match(unsafe.message, /invalid repository path/)
    assert.ok(server.requestsFor('GET', /\/src\//).some(entry => entry.query.format === 'meta'))
    await assert.rejects(small.fileText(ref(7), short(SHAS.pr7), 'README.md', signal()), /invalid commit/)
  })

  it('finds open pull requests by head branch, excluding the default branch and forks', async () => {
    const found = await provider.findByHead(repo, 'feature/demo', signal())
    assert.deepEqual(found, [ref(7), ref(14)])
    const list = server.requestsFor('GET', /\/pullrequests$/)[0]
    assert.equal(list.query.state, 'OPEN')
    assert.equal(list.query.q, 'source.branch.name="feature/demo"')
    assert.equal(list.query.pagelen, '50')
    const listRequests = server.requestsFor('GET', /\/pullrequests$/).length
    assert.deepEqual(await provider.findByHead(repo, 'main', signal()), [])
    assert.equal(server.requestsFor('GET', /\/pullrequests$/).length, listRequests)
    await assert.rejects(
      provider.findByHead({ ...repo, host: 'github.com' }, 'feature/demo', signal()),
      /host "github\.com" is not configured/,
    )
    await assert.rejects(provider.findByHead(repo, '', signal()), /branch must be a non-empty string/)
  })

  it('reports readiness from /user and classifies missing, rejected, and failed probes', async () => {
    assert.deepEqual(await provider.readiness('bitbucket.org', signal()), { state: 'ready', message: null, signIn: null })
    assert.equal(server.requestsFor('GET', '/user').length, 1)
    assert.equal(server.requestsFor('GET', '/user')[0].auth, 'bearer')

    delete process.env.DSH_FORGE_BITBUCKET_TEST_UNSET_TOKEN
    const noToken = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, token: '', tokenEnv: 'DSH_FORGE_BITBUCKET_TEST_UNSET_TOKEN', timeoutMs: 2000,
    })
    assert.deepEqual(await noToken.readiness('bitbucket.org', signal()), {
      state: 'unauthenticated',
      message: 'No Bitbucket access token is configured; set config.token or the tokenEnv environment variable (default BITBUCKET_TOKEN).',
      signIn: null,
    })
    assert.equal(server.requestsFor('GET', '/user').length, 1)

    const bad = new BitbucketProvider({ apiBaseUrl: server.apiBaseUrl, token: 'wrong-token', timeoutMs: 2000 })
    const rejected = await bad.readiness('bitbucket.org', signal())
    assert.equal(rejected.state, 'unauthenticated')
    assert.match(rejected.message, /credentials were rejected/)

    assert.deepEqual(await provider.readiness('github.com', signal()), {
      state: 'unavailable', message: 'forge-bitbucket: host "github.com" is not configured', signIn: null,
    })

    server.failNext('GET', '/user', { status: 500, body: errorBody('probe failed') })
    const failed = await provider.readiness('bitbucket.org', signal())
    assert.equal(failed.state, 'unavailable')
    assert.match(failed.message, /probe failed/)
  })

  it('reads descriptions with no labels or rewritten images', async () => {
    const description = await provider.readDescription(ref(7), signal())
    assert.equal(description.body, 'Adds a demo widget.\n\n- one\n- two')
    assert.deepEqual(description.labels, [])
    assert.equal(description.labelsTruncated, false)
    assert.deepEqual(description.images, {})
    assert.equal(description.imagesExpireAt, null)
    assert.equal(description.createdAt, '2026-12-14T09:00:00.000000+00:00')
  })

  it('caches abbreviated head resolution by commit and reuses it across polls', async () => {
    await provider.fetch([ref(7)], signal())
    await provider.fetch([ref(7)], signal())
    assert.equal(server.requestsFor('GET', /\/commit\/aaaaaaaaaaaa$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/diffstat\/7$/).length, 1)
    assert.equal(server.requestsFor('GET', /\/pullrequests\/7$/).length, 2)

    server.pr('acme/widgets', 7).source.commit.hash = short(SHAS.moved)
    await provider.fetch([ref(7)], signal())
    assert.equal(server.requestsFor('GET', /\/diffstat\/7$/).length, 2)
  })

  it('reads public pull requests anonymously when no token is configured', async () => {
    const anon = new BitbucketProvider({
      apiBaseUrl: server.apiBaseUrl, token: '', tokenEnv: 'DSH_FORGE_BITBUCKET_TEST_UNSET_TOKEN', timeoutMs: 2000,
    })
    const snapshot = (await anon.fetch([ref(7)], signal())).get(changeRequestKey(ref(7)))
    assert.equal(snapshot.title, 'Add widgets demo')
    assert.ok(server.requests.every(entry => entry.auth === 'none'))
  })
})
