/**
 * Deterministic Bitbucket Cloud fixtures used by the loopback mock.
 *
 * Bitbucket abbreviates pull request commit hashes to 12 characters, so every pull request
 * fixture reports a short source commit hash while the commit map holds full object names. That
 * is what forces the provider to resolve the full head commit.
 */

/** Test credential accepted by the mock (never a real token). */
export const TOKEN = 'bb-test-access-token-0123456789'

/** Atlassian account email accepted by the mock for basic auth. */
export const EMAIL = 'forge-bot@example.test'

/** Test repository full name. */
export const REPO_FULL = 'acme/widgets'

/** First 12 characters of a commit hash, as Bitbucket pull request payloads abbreviate it. */
export const short = hash => hash.slice(0, 12)

/** Build a 40-character object name filled with one hexadecimal digit. */
const fill = ch => ch.repeat(40)

/** Deterministic head and base commit object names. */
export const SHAS = {
  pr7Base: fill('1'),
  pr7: fill('a'),
  pr8Base: fill('2'),
  pr8: fill('b'),
  pr9Base: fill('3'),
  pr9: fill('c'),
  pr10Base: fill('4'),
  pr10: fill('d'),
  pr12Base: fill('5'),
  pr12: fill('e'),
  pr14Base: fill('6'),
  pr14: fill('f'),
  forkBase: fill('7'),
  fork: fill('9'),
  moved: fill('8'),
  merge: fill('0'),
}

/** Account object as Bitbucket reports it (nickname, no username for modern accounts). */
function account(login, extra = {}) {
  const { displayName = login, ...rest } = extra
  return {
    type: 'user',
    display_name: displayName,
    nickname: login,
    uuid: `{${login}}`,
    account_id: `acc-${login}`,
    links: { avatar: { href: `https://avatar.example.test/${encodeURIComponent(login)}.png` } },
    ...rest,
  }
}

/** A participant record for a reviewer or commenter. */
function participant(login, { approved = false, state = null, role = 'REVIEWER' } = {}) {
  return {
    type: 'participant',
    user: account(login),
    role,
    approved,
    state,
    ...(state === null ? {} : { participated_on: '2026-12-14T08:30:00.000000+00:00' }),
  }
}

/** Pull request source or destination endpoint. */
function endpoint(branch, commit, fullName, branchExtra = {}) {
  return {
    branch: { name: branch, ...branchExtra },
    commit: { type: 'commit', hash: short(commit) },
    repository: { type: 'repository', full_name: fullName, name: fullName.split('/')[1] },
  }
}

/** Build a pull request fixture. */
function pullRequest({
  id, title, description = '', state, draft = false, author = 'widget-maker',
  reviewers = [], participants = [], sourceBranch, sourceCommit, sourceRepo = REPO_FULL,
  baseBranch, baseCommit, destinationExtra = {}, created = '2026-12-14T09:00:00.000000+00:00',
  updated = '2026-12-14T10:00:00.000000+00:00', closed = undefined,
}) {
  return {
    type: 'pullrequest',
    id,
    title,
    description,
    state,
    draft,
    close_source_branch: false,
    author: account(author),
    reviewers,
    participants,
    source: endpoint(sourceBranch, sourceCommit, sourceRepo),
    destination: endpoint(baseBranch, baseCommit, REPO_FULL, destinationExtra),
    created_on: created,
    updated_on: updated,
    ...(closed === undefined ? {} : { closed_on: closed }),
    ...(state === 'MERGED' ? { merge_commit: { type: 'commit', hash: short(SHAS.merge) } } : {}),
    links: { html: { href: `https://bitbucket.org/acme/widgets/pull-requests/${id}` } },
  }
}

/** A Bitbucket commit status. */
export function makeStatus(key, name, state, extra = {}) {
  return {
    type: 'build',
    key,
    name,
    state,
    url: `https://ci.example.test/${encodeURIComponent(key)}`,
    created_on: '2026-12-14T08:00:00.000000+00:00',
    updated_on: '2026-12-14T08:05:00.000000+00:00',
    ...extra,
  }
}

/** Build a commit object. */
function commit(hash, message, parents = []) {
  return {
    type: 'commit',
    hash,
    message,
    date: '2026-12-14T09:00:00+00:00',
    parents: parents.map(parent => ({ type: 'commit', hash: parent })),
    author: { raw: 'Test User <test@example.test>' },
  }
}

/** Mergeability check helper. */
function check(type, extra = {}) {
  return { type, required: true, blocking: false, status: 'PASSED', ...extra }
}

/** Build one fresh copy of the fixture set. */
export function createFixtures() {
  const mainBranch = {
    branch: { name: 'main', merge_strategies: ['merge_commit', 'squash', 'fast_forward'], default_merge_strategy: 'merge_commit' },
  }
  const squashOnly = { merge_strategies: ['squash'], default_merge_strategy: 'squash' }
  const fastForwardOnly = { merge_strategies: ['fast_forward'], default_merge_strategy: 'fast_forward' }

  const pr7 = pullRequest({
    id: 7,
    title: 'Add widgets demo',
    description: 'Adds a demo widget.\n\n- one\n- two',
    state: 'OPEN',
    author: 'widget-maker',
    reviewers: [account('reviewer-one'), account('reviewer-two')],
    participants: [participant('reviewer-one', { approved: true, state: 'approved' }), participant('reviewer-two', { approved: true, state: 'approved' })],
    sourceBranch: 'feature/demo',
    sourceCommit: SHAS.pr7,
    baseBranch: 'main',
    baseCommit: SHAS.pr7Base,
    destinationExtra: mainBranch.branch,
  })
  const pr8 = pullRequest({
    id: 8,
    title: 'Draft: refactor widgets',
    description: 'Work in progress.',
    state: 'OPEN',
    draft: true,
    author: 'widget-maker',
    reviewers: [account('reviewer-one'), account('reviewer-two'), account('reviewer-three')],
    participants: [
      participant('reviewer-one', { approved: true, state: 'approved' }),
      participant('reviewer-two'),
      participant('reviewer-three', { state: 'changes_requested' }),
    ],
    sourceBranch: 'feature/draft',
    sourceCommit: SHAS.pr8,
    baseBranch: 'main',
    baseCommit: SHAS.pr8Base,
    destinationExtra: squashOnly,
    updated: '2026-12-13T10:00:00.000000+00:00',
  })
  const pr9 = pullRequest({
    id: 9,
    title: 'Merge release',
    description: 'Release merge.',
    state: 'MERGED',
    author: 'widget-maker',
    reviewers: [account('reviewer-one')],
    participants: [participant('reviewer-one', { approved: true, state: 'approved' })],
    sourceBranch: 'release',
    sourceCommit: SHAS.pr9,
    baseBranch: 'main',
    baseCommit: SHAS.pr9Base,
    destinationExtra: mainBranch.branch,
    closed: '2026-12-12T12:00:00.000000+00:00',
    updated: '2026-12-12T12:00:00.000000+00:00',
  })
  const pr10 = pullRequest({
    id: 10,
    title: 'Declined experiment',
    description: '',
    state: 'DECLINED',
    author: 'widget-maker',
    sourceBranch: 'experiment',
    sourceCommit: SHAS.pr10,
    baseBranch: 'main',
    baseCommit: SHAS.pr10Base,
    destinationExtra: mainBranch.branch,
    closed: '2026-12-11T11:00:00.000000+00:00',
    updated: '2026-12-11T11:00:00.000000+00:00',
  })
  const pr12 = pullRequest({
    id: 12,
    title: 'Linear history change',
    description: '',
    state: 'OPEN',
    author: 'widget-maker',
    sourceBranch: 'linear',
    sourceCommit: SHAS.pr12,
    baseBranch: 'main',
    baseCommit: SHAS.pr12Base,
    destinationExtra: fastForwardOnly,
  })
  const pr13 = pullRequest({
    id: 13,
    title: 'Fork change',
    description: 'From a fork.',
    state: 'OPEN',
    author: 'fork-author',
    sourceBranch: 'feature/demo',
    sourceCommit: SHAS.fork,
    sourceRepo: 'fork/widgets',
    baseBranch: 'main',
    baseCommit: SHAS.forkBase,
    destinationExtra: mainBranch.branch,
    updated: '2026-12-12T10:00:00.000000+00:00',
  })
  const pr14 = pullRequest({
    id: 14,
    title: 'Second demo',
    description: 'Another change on the demo branch.',
    state: 'OPEN',
    author: 'widget-maker',
    sourceBranch: 'feature/demo',
    sourceCommit: SHAS.pr14,
    baseBranch: 'main',
    baseCommit: SHAS.pr14Base,
    destinationExtra: mainBranch.branch,
    updated: '2026-12-15T10:00:00.000000+00:00',
  })

  const passedGit = check('git_mergeability_check', { reason: 'clean' })
  const passedState = check('pullrequest_state_check', { state: 'OPEN' })
  const passedPermission = check('current_user_permission_check')

  return {
    user: account('test-user'),
    repos: {
      'acme/widgets': {
        type: 'repository',
        full_name: 'acme/widgets',
        name: 'widgets',
        slug: 'widgets',
        mainbranch: { type: 'branch', name: 'main' },
        owner: { type: 'team', display_name: 'Acme', username: 'acme' },
        is_private: false,
      },
      'fork/widgets': {
        type: 'repository',
        full_name: 'fork/widgets',
        name: 'widgets',
        slug: 'widgets',
        mainbranch: { type: 'branch', name: 'main' },
        owner: { type: 'team', display_name: 'Fork', username: 'fork' },
        is_private: false,
      },
    },
    pullRequests: {
      [REPO_FULL]: [pr7, pr8, pr9, pr10, pr12, pr13, pr14],
    },
    commits: {
      [REPO_FULL]: {
        [SHAS.pr7Base]: commit(SHAS.pr7Base, 'Base for demo'),
        [SHAS.pr7]: commit(SHAS.pr7, 'Add widgets demo', [SHAS.pr7Base]),
        [SHAS.pr8Base]: commit(SHAS.pr8Base, 'Base for refactor'),
        [SHAS.pr8]: commit(SHAS.pr8, 'Refactor widgets', [SHAS.pr8Base]),
        [SHAS.pr9Base]: commit(SHAS.pr9Base, 'Base for release'),
        [SHAS.pr9]: commit(SHAS.pr9, 'Merge release', [SHAS.pr9Base]),
        [SHAS.pr10Base]: commit(SHAS.pr10Base, 'Base for experiment'),
        [SHAS.pr10]: commit(SHAS.pr10, 'Experiment', [SHAS.pr10Base]),
        [SHAS.pr12Base]: commit(SHAS.pr12Base, 'Base for linear change'),
        [SHAS.pr12]: commit(SHAS.pr12, 'Linear history change', [SHAS.pr12Base]),
        [SHAS.pr14Base]: commit(SHAS.pr14Base, 'Base for second demo'),
        [SHAS.pr14]: commit(SHAS.pr14, 'Second demo', [SHAS.pr14Base]),
        [SHAS.moved]: commit(SHAS.moved, 'Moved head', [SHAS.pr7Base]),
        [SHAS.merge]: commit(SHAS.merge, 'Merge commit'),
      },
    },
    statuses: {
      [`${REPO_FULL}#${SHAS.pr7}`]: [
        makeStatus('build-1', 'build', 'SUCCESSFUL', { created_on: '2026-12-14T08:00:00.000000+00:00', updated_on: '2026-12-14T08:05:00.000000+00:00' }),
        makeStatus('tests-1', 'unit tests', 'FAILED', { url: 'https://ci.example.test/tests/1', created_on: '2026-12-14T08:00:00.000000+00:00', updated_on: '2026-12-14T08:06:00.000000+00:00' }),
        makeStatus('lint-1', 'lint', 'INPROGRESS', { url: 'https://ci.example.test/lint/1', created_on: '2026-12-14T08:00:00.000000+00:00', updated_on: '2026-12-14T08:01:00.000000+00:00' }),
      ],
      [`${REPO_FULL}#${SHAS.pr8}`]: [
        makeStatus('build-2', 'build', 'SUCCESSFUL', { url: 'https://ci.example.test/build/2' }),
        makeStatus('tests-2', 'unit tests', 'SUCCESSFUL', { url: 'https://ci.example.test/tests/2' }),
      ],
      [`${REPO_FULL}#${SHAS.pr9}`]: [
        makeStatus('build-3', 'build', 'SUCCESSFUL', { url: 'https://ci.example.test/build/3' }),
      ],
    },
    diffstats: {
      [`${REPO_FULL}#7`]: [
        { type: 'diffstat', status: 'modified', lines_added: 3, lines_removed: 1 },
        { type: 'diffstat', status: 'added', lines_added: 2, lines_removed: 0 },
      ],
      [`${REPO_FULL}#8`]: [{ type: 'diffstat', status: 'modified', lines_added: 1, lines_removed: 0 }],
      [`${REPO_FULL}#9`]: [{ type: 'diffstat', status: 'modified', lines_added: 2, lines_removed: 1 }],
      [`${REPO_FULL}#10`]: [],
      [`${REPO_FULL}#12`]: [{ type: 'diffstat', status: 'added', lines_added: 1, lines_removed: 0 }],
      [`${REPO_FULL}#13`]: [{ type: 'diffstat', status: 'added', lines_added: 1, lines_removed: 0 }],
      [`${REPO_FULL}#14`]: [],
    },
    diffs: {
      [`${REPO_FULL}#7`]: 'diff --git a/src/app.js b/src/app.js\nindex 1111111..2222222 100644\n--- a/src/app.js\n+++ b/src/app.js\n@@ -1 +1,2 @@\n export const app = true\n+export const demo = true\n',
      [`${REPO_FULL}#8`]: 'diff --git a/src/app.js b/src/app.js\n--- a/src/app.js\n+++ b/src/app.js\n@@ -1 +1 @@\n-export const app = false\n+export const app = true\n',
      [`${REPO_FULL}#9`]: 'diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1 +1,2 @@\n # Widgets\n+Release.\n',
      [`${REPO_FULL}#10`]: '',
      [`${REPO_FULL}#12`]: 'diff --git a/src/linear.js b/src/linear.js\nnew file mode 100644\n--- /dev/null\n+++ b/src/linear.js\n@@ -0,0 +1 @@\n+export const linear = true\n',
      [`${REPO_FULL}#13`]: 'diff --git a/fork.txt b/fork.txt\n--- /dev/null\n+++ b/fork.txt\n@@ -0,0 +1 @@\n+fork\n',
      [`${REPO_FULL}#14`]: '',
    },
    contents: {
      [`${REPO_FULL}:README.md`]: '# Widgets\n\nDemo repository.\n',
      [`${REPO_FULL}:src/app.js`]: 'export const app = true\n',
      [`${REPO_FULL}:big.txt`]: 'x'.repeat(2048),
      [`${REPO_FULL}:docs/guide.md`]: '# Guide\n',
    },
    mergeability: {
      [`${REPO_FULL}#7`]: [passedState, passedGit, passedPermission],
      [`${REPO_FULL}#8`]: [
        { type: 'pullrequest_state_check', required: true, status: 'FAILED', blocking: true, state: 'DRAFT' },
        { type: 'git_mergeability_check', required: true, status: 'FAILED', blocking: true, reason: 'conflicts' },
      ],
      [`${REPO_FULL}#12`]: [passedState, passedGit, passedPermission],
      [`${REPO_FULL}#13`]: [passedState, passedGit, passedPermission],
      [`${REPO_FULL}#14`]: [passedState, passedGit, passedPermission],
    },
  }
}
