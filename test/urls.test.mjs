import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  BitbucketProvider, changeRequestKey, encodePath, isCommit, isObjectName, parseChangeRequestUrl, parseRemoteUrl,
} from '../src/index.js'

const repo = (overrides = {}) => ({ forge: 'bitbucket', host: 'bitbucket.org', owner: 'Acme', name: 'Widgets', ...overrides })

describe('remote and pull request URLs', () => {
  it('parses HTTPS, SSH, git, and scp remotes for bitbucket.org', () => {
    const provider = new BitbucketProvider()
    const expected = { forge: 'bitbucket', host: 'bitbucket.org', owner: 'acme', name: 'widgets' }
    for (const url of [
      'https://bitbucket.org/acme/widgets',
      'https://bitbucket.org/acme/widgets.git',
      'https://bitbucket.org/acme/widgets/',
      'https://bitbucket.org/acme/widgets.git/',
      'http://bitbucket.org/acme/widgets.git',
      'https://user@bitbucket.org/acme/widgets.git',
      'git@bitbucket.org:acme/widgets.git',
      'git@bitbucket.org:acme/widgets',
      'ssh://git@bitbucket.org:22/acme/widgets.git',
      'ssh://git@bitbucket.org/acme/widgets.git',
      'git://bitbucket.org/acme/widgets',
    ]) {
      assert.deepEqual(provider.repositoryFromRemote(url), expected, url)
    }
  })

  it('accepts configured hosts only and keeps HTTP ports in the host identity', () => {
    const provider = new BitbucketProvider({ hosts: ['bitbucket.org', 'bitbucket.example.test', 'bitbucket.org:8443'] })
    assert.deepEqual(provider.repositoryFromRemote('git@bitbucket.example.test:acme/widgets.git'), {
      forge: 'bitbucket', host: 'bitbucket.example.test', owner: 'acme', name: 'widgets',
    })
    assert.deepEqual(provider.repositoryFromRemote('https://bitbucket.org:8443/acme/widgets.git'), {
      forge: 'bitbucket', host: 'bitbucket.org:8443', owner: 'acme', name: 'widgets',
    })
    // SSH transport ports are not part of the host identity, so this is still bitbucket.org.
    assert.deepEqual(provider.repositoryFromRemote('ssh://git@bitbucket.org:8443/acme/widgets.git'), {
      forge: 'bitbucket', host: 'bitbucket.org', owner: 'acme', name: 'widgets',
    })
    assert.equal(new BitbucketProvider().repositoryFromRemote('https://bitbucket.example.test/acme/widgets.git'), undefined)
  })

  it('rejects non-Bitbucket, malformed, and nested remote URLs', () => {
    const provider = new BitbucketProvider()
    for (const url of [
      'https://github.com/acme/widgets.git',
      'git@github.com:acme/widgets.git',
      'https://bitbucket.org/acme',
      'https://bitbucket.org/acme/widgets/tree/main',
      'https://bitbucket.org/acme/widgets.git/extra',
      'https://bitbucket.org/../widgets',
      'https://bitbucket.org/acme/..',
      'https://bitbucket.org/acme/widgets?x=1',
      'not a remote',
      '',
      undefined,
    ]) {
      assert.equal(provider.repositoryFromRemote(url), undefined, String(url))
    }
  })

  it('parses pull request web URLs with trailing paths, queries, and fragments', () => {
    const provider = new BitbucketProvider()
    const expected = { repository: repo({ owner: 'acme', name: 'widgets' }), number: 14 }
    for (const url of [
      'https://bitbucket.org/acme/widgets/pull-requests/14',
      'https://bitbucket.org/acme/widgets/pull-requests/14/diff',
      'https://bitbucket.org/acme/widgets/pull-requests/14/commits?x=1#top',
      'http://bitbucket.org/acme/widgets/pull-requests/14',
      'https://BITBUCKET.ORG/acme/widgets/pull-requests/14',
    ]) {
      assert.deepEqual(provider.changeRequestFromUrl(url), expected, url)
    }
  })

  it('rejects non-pull-request, zero-number, and non-served URLs', () => {
    const provider = new BitbucketProvider()
    for (const url of [
      'https://bitbucket.org/acme/widgets/pull-request/14',
      'https://bitbucket.org/acme/widgets/pullrequests/14',
      'https://bitbucket.org/acme/widgets/pull-requests/0',
      'https://bitbucket.org/acme/widgets/pull-requests/abc',
      'https://bitbucket.org/acme/widgets/issues/14',
      'https://github.com/acme/widgets/pull-requests/14',
      'https://bitbucket.org/acme/widgets/pull-requests/14abc',
      'not a url',
      undefined,
    ]) {
      assert.equal(provider.changeRequestFromUrl(url), undefined, String(url))
    }
  })

  it('builds canonical change request and file URLs, round-tripping parsed URLs', () => {
    const provider = new BitbucketProvider()
    const ref = { repository: repo({ owner: 'acme', name: 'widgets' }), number: 14 }
    assert.equal(provider.changeRequestUrl(ref), 'https://bitbucket.org/acme/widgets/pull-requests/14')
    assert.deepEqual(provider.changeRequestFromUrl(provider.changeRequestUrl(ref)), ref)
    assert.equal(
      provider.fileUrl(ref, 'a'.repeat(40), 'docs/my file.md'),
      `https://bitbucket.org/acme/widgets/src/${'a'.repeat(40)}/docs/my%20file.md`,
    )
    assert.throws(() => provider.fileUrl(ref, 'a'.repeat(40), '../secret'), /invalid repository path/)
  })

  it('normalizes hosts to lowercase and resolves custom hosts', () => {
    const provider = new BitbucketProvider({ hosts: ['Bitbucket.ORG'] })
    assert.deepEqual(provider.hosts, ['bitbucket.org'])
    assert.equal(provider.repositoryFromRemote('https://Bitbucket.org/acme/widgets.git')?.host, 'bitbucket.org')
    assert.equal(provider.changeRequestFromUrl('https://bitbucket.org/acme/widgets/pull-requests/1')?.repository.host, 'bitbucket.org')
  })

  it('builds canonical keys matching the DSH 0.3.0-rc.3/rc.4 format', () => {
    assert.equal(
      changeRequestKey({ repository: { forge: 'bitbucket', host: 'BITBUCKET.ORG', owner: 'Acme', name: 'Widgets' }, number: 7 }),
      'bitbucket:bitbucket.org/acme/widgets#7',
    )
  })

  it('encodes file paths segment by segment and rejects unsafe paths', () => {
    assert.equal(encodePath('docs/my file.md'), 'docs/my%20file.md')
    assert.equal(encodePath('a/b#c?d.txt'), 'a/b%23c%3Fd.txt')
    for (const path of ['', '/abs', 'a//b', 'a/../b', './a', 'a/.', 'a/\0b', undefined]) {
      assert.throws(() => encodePath(path), /invalid repository path/, String(path))
    }
  })

  it('recognizes full SHA-1/SHA-256 commits and abbreviated object names', () => {
    assert.equal(isCommit('a'.repeat(40)), true)
    assert.equal(isCommit('A'.repeat(64)), true)
    assert.equal(isCommit('a'.repeat(39)), false)
    assert.equal(isCommit('g'.repeat(40)), false)
    assert.equal(isCommit(undefined), false)
    assert.equal(isObjectName('a'.repeat(12)), true)
    assert.equal(isObjectName('a'.repeat(7)), true)
    assert.equal(isObjectName('a'.repeat(6)), false)
    assert.equal(isObjectName('a'.repeat(65)), false)
  })

  it('parses remotes independently of the provider instance', () => {
    assert.deepEqual(parseRemoteUrl('git@bitbucket.org:acme/widgets.git'), { host: 'bitbucket.org', owner: 'acme', name: 'widgets' })
    assert.deepEqual(parseChangeRequestUrl('https://bitbucket.org/acme/widgets/pull-requests/3'), {
      host: 'bitbucket.org', owner: 'acme', name: 'widgets', number: 3,
    })
  })
})
