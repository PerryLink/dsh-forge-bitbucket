import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkStateOf, checksOf, concreteMergeStrategy, descriptionFromBitbucket, loginOf, mergeMethodsOf, reviewDecisionOf,
  reviewersOf, rollupOf, stateOf, sumDiffstat, verdictOf,
} from '../src/index.js'

const account = (login, extra = {}) => ({
  type: 'user', nickname: login, uuid: `{${login}}`, account_id: `acc-${login}`, links: { avatar: { href: `https://avatar.example.test/${login}.png` } }, ...extra,
})
const participant = (login, extra = {}) => ({ user: account(login), role: 'REVIEWER', approved: false, state: null, ...extra })

describe('Bitbucket payload mapping', () => {
  it('maps pull request states and rejects unknown ones', () => {
    assert.equal(stateOf({ state: 'OPEN' }), 'open')
    assert.equal(stateOf({ state: 'MERGED' }), 'merged')
    assert.equal(stateOf({ state: 'DECLINED' }), 'closed')
    assert.equal(stateOf({ state: 'SUPERSEDED' }), 'closed')
    assert.equal(stateOf({ state: 'open' }), 'open')
    assert.throws(() => stateOf({ state: 'DRAFT' }), /unknown pull request state/)
    assert.throws(() => stateOf({}), /unknown pull request state/)
  })

  it('picks the best available account login', () => {
    assert.equal(loginOf({ username: 'handle', nickname: 'Nick', display_name: 'Display' }), 'handle')
    assert.equal(loginOf({ nickname: 'Nick', display_name: 'Display' }), 'Nick')
    assert.equal(loginOf({ display_name: 'Display' }), 'Display')
    assert.equal(loginOf({ display_name: '  ' }), null)
    assert.equal(loginOf(null), null)
  })

  it('maps participant approval states onto review verdicts', () => {
    assert.equal(verdictOf({ state: 'approved' }), 'approved')
    assert.equal(verdictOf({ approved: true }), 'approved')
    assert.equal(verdictOf({ state: 'changes_requested' }), 'changes-requested')
    assert.equal(verdictOf({ approved: false, state: null }), null)
    assert.equal(verdictOf(null), null)
  })

  it('maps requested reviewers then other reviewers, excluding the author and commenters', () => {
    const pr = {
      author: account('author'),
      reviewers: [account('one'), account('two'), account('missing')],
      participants: [
        participant('one', { approved: true, state: 'approved' }),
        participant('author', { approved: true, state: 'approved' }),
        participant('commenter'),
        participant('other', { approved: true, state: 'approved' }),
      ],
    }
    const { reviewers, reviewersTruncated } = reviewersOf(pr, { maxReviewers: 10 })
    assert.deepEqual(reviewers.map(reviewer => [reviewer.login, reviewer.requested, reviewer.verdict]), [
      ['one', true, 'approved'],
      ['two', true, null],
      ['missing', true, null],
      ['other', false, 'approved'],
    ])
    assert.equal(reviewersTruncated, false)
    assert.equal(reviewers.some(reviewer => reviewer.login === 'author' || reviewer.login === 'commenter'), false)

    const truncated = reviewersOf(pr, { maxReviewers: 2 })
    assert.equal(truncated.reviewers.length, 2)
    assert.equal(truncated.reviewersTruncated, true)
  })

  it('maps bot and team account kinds and avatar URLs', () => {
    const pr = {
      author: account('author'),
      reviewers: [account('bot', { type: 'app_user' }), account('team', { type: 'team' })],
      participants: [],
    }
    const { reviewers } = reviewersOf(pr, { maxReviewers: 10 })
    assert.deepEqual(reviewers.map(reviewer => [reviewer.login, reviewer.kind, reviewer.avatarUrl]), [
      ['bot', 'bot', 'https://avatar.example.test/bot.png'],
      ['team', 'team', 'https://avatar.example.test/team.png'],
    ])
  })

  it('approximates the review decision from requested reviewers and participants', () => {
    const requestedApproved = {
      author: account('author'),
      reviewers: [account('one')],
      participants: [participant('one', { approved: true, state: 'approved' })],
    }
    assert.equal(reviewDecisionOf(requestedApproved), 'approved')
    assert.equal(reviewDecisionOf({
      author: account('author'),
      reviewers: [account('one'), account('two')],
      participants: [participant('one', { approved: true, state: 'approved' })],
    }), 'review-required')
    assert.equal(reviewDecisionOf({
      author: account('author'),
      reviewers: [account('one')],
      participants: [participant('one', { approved: true, state: 'approved' }), participant('three', { state: 'changes_requested' })],
    }), 'changes-requested')
    assert.equal(reviewDecisionOf({
      author: account('author'),
      reviewers: [],
      participants: [participant('one', { approved: true, state: 'approved' })],
    }), 'none')
    assert.equal(reviewDecisionOf({
      author: account('author'),
      reviewers: [account('one')],
      participants: [participant('one', { approved: true, state: 'approved' }), participant('author', { state: 'changes_requested' })],
    }), 'approved')
  })

  it('derives merge methods from destination branch strategies and the default strategy', () => {
    const main = {
      destination: {
        branch: { name: 'main', merge_strategies: ['merge_commit', 'squash', 'fast_forward'], default_merge_strategy: 'merge_commit' },
      },
    }
    assert.deepEqual(mergeMethodsOf(main, ['squash']), ['merge', 'squash', 'rebase'])
    assert.deepEqual(mergeMethodsOf({
      destination: { branch: { merge_strategies: ['merge_commit', 'squash'], default_merge_strategy: 'squash' } },
    }, ['merge']), ['squash', 'merge'])
    assert.deepEqual(mergeMethodsOf({
      destination: { branch: { merge_strategies: ['fast_forward'], default_merge_strategy: 'fast_forward' } },
    }, ['merge']), ['rebase'])
    assert.deepEqual(mergeMethodsOf({ destination: { branch: { name: 'main' } } }, ['merge', 'squash']), ['merge', 'squash'])
  })

  it('picks the concrete merge strategy for one DSH merge method', () => {
    assert.equal(concreteMergeStrategy('merge', { merge_strategies: ['merge_commit', 'squash'] }), 'merge_commit')
    assert.equal(concreteMergeStrategy('squash', { merge_strategies: ['squash'] }), 'squash')
    assert.equal(concreteMergeStrategy('squash', { merge_strategies: ['squash_fast_forward'] }), 'squash_fast_forward')
    assert.equal(concreteMergeStrategy('rebase', { merge_strategies: ['fast_forward'] }), 'fast_forward')
    assert.equal(concreteMergeStrategy('rebase', { merge_strategies: ['rebase_merge'] }), 'rebase_merge')
    assert.equal(concreteMergeStrategy('merge', { merge_strategies: ['squash'] }), null)
    assert.equal(concreteMergeStrategy('squash', undefined), 'squash')
    assert.equal(concreteMergeStrategy('bogus', { merge_strategies: ['merge_commit'] }), null)
  })

  it('maps Bitbucket commit status states and rollups', () => {
    assert.equal(checkStateOf('SUCCESSFUL'), 'success')
    assert.equal(checkStateOf('FAILED'), 'failure')
    assert.equal(checkStateOf('STOPPED'), 'cancelled')
    assert.equal(checkStateOf('INPROGRESS'), 'pending')
    assert.equal(checkStateOf('SOMETHING_NEW'), 'pending')
    const { checks, checksRollup } = checksOf([
      { key: 'a', name: 'build', state: 'SUCCESSFUL', url: 'https://ci.example/a', created_on: '2026-12-14T08:00:00Z', updated_on: '2026-12-14T08:05:00Z' },
      { key: 'b', state: 'INPROGRESS', links: { self: { href: 'https://api.example/status/b' } } },
      { key: 'c', state: 'STOPPED', created_on: 'bad', updated_on: 'bad' },
    ])
    assert.equal(checks[0].completedAt, '2026-12-14T08:05:00Z')
    assert.equal(checks[0].url, 'https://ci.example/a')
    assert.equal(checks[1].name, 'b')
    assert.equal(checks[1].url, 'https://api.example/status/b')
    assert.equal(checks[1].completedAt, null)
    assert.equal(checks[1].startedAt, null)
    assert.equal(checks[2].state, 'cancelled')
    assert.equal(checks[2].completedAt, null)
    assert.equal(checksRollup, 'pending')
    assert.equal(rollupOf([]), 'none')
    assert.equal(rollupOf([{ state: 'success' }, { state: 'neutral' }]), 'success')
    assert.equal(rollupOf([{ state: 'cancelled' }]), 'failure')
    assert.equal(rollupOf([{ state: 'failure' }, { state: 'pending' }]), 'pending')
  })

  it('sums diffstat additions and deletions', () => {
    assert.deepEqual(sumDiffstat([{ lines_added: 3, lines_removed: 1 }, { lines_added: 2, lines_removed: 0 }]), {
      additions: 5, deletions: 1,
    })
    assert.deepEqual(sumDiffstat([]), { additions: 0, deletions: 0 })
    assert.throws(() => sumDiffstat([{ lines_added: -1 }]), /non-negative integer/)
    assert.throws(() => sumDiffstat(null), /not an array/)
  })

  it('maps descriptions with no Bitbucket labels or rewritten images', () => {
    const description = descriptionFromBitbucket({
      description: 'Hello\n\n![alt](https://bitbucket.org/x.png)',
      created_on: '2026-12-14T09:00:00Z',
      labels: [{ name: 'ignored' }],
    })
    assert.equal(description.body, 'Hello\n\n![alt](https://bitbucket.org/x.png)')
    assert.deepEqual(description.labels, [])
    assert.equal(description.labelsTruncated, false)
    assert.deepEqual(description.images, {})
    assert.equal(description.imagesExpireAt, null)
    assert.equal(description.createdAt, '2026-12-14T09:00:00Z')
  })
})
