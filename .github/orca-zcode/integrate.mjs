// Used in both a read-only build and a clean publisher. Neither checks out code with a signing key.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'

const { head, upstream, tag, timestamp } = JSON.parse(process.env.PLAN)
const pin = 'config/orca-zcode-upstream.json'
const previous = JSON.parse(readFileSync(pin, 'utf8'))
const remote = 'https://github.com/stablyai/orca.git'
function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).trim()
}

function stable(value) {
  assert.match(value, /^v\d+\.\d+\.\d+$/)
  return value.slice(1).split('.').map(Number)
}

function fetchTag(version, expected) {
  assert.match(expected, /^[a-f0-9]{40}$/)
  git('fetch', '--no-tags', '--depth=1', remote, `refs/tags/${version}`)
  assert.equal(
    git('rev-parse', 'FETCH_HEAD^{commit}'),
    expected,
    `Unexpected tag change: ${version}`
  )
}

function merge() {
  const next = stable(tag)
  const base = stable(previous.tag)
  assert.equal(git('rev-parse', 'HEAD'), head)
  assert.equal(git('status', '--porcelain'), '', 'Expected a clean checkout')
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).version, previous.tag.slice(1))
  if (tag === previous.tag) {
    assert.equal(upstream, previous.commit, 'Refusing a moved stable tag')
    return head
  }
  const changed = next.findIndex((value, i) => value !== base[i])
  assert.ok(next[changed] > base[changed], 'Refusing an upstream downgrade')
  fetchTag(previous.tag, previous.commit)
  fetchTag(tag, upstream)
  // Stable cuts can be cherry-picks. Reapply only the fork delta, using the exact prior release.
  let merged
  try {
    merged = git('merge-tree', '--write-tree', `--merge-base=${previous.commit}`, upstream, head)
  } catch (error) {
    console.error(
      'Cannot combine upstream and fork. No branch or release was updated.',
      error.stdout
    )
    throw error
  }
  assert.match(merged, /^[a-f0-9]{40}$/)
  git('read-tree', '-m', '-u', merged)
  // Release automation is maintained in the fork. Upstream changes cannot install workflows.
  git(
    'restore',
    '--source',
    head,
    '--staged',
    '--worktree',
    '--',
    '.github/workflows',
    '.github/orca-zcode'
  )
  writeFileSync(pin, `${JSON.stringify({ tag, commit: upstream }, null, 2)}\n`)
  git('add', '--', pin)
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).version, tag.slice(1))
  git('diff', '--cached', '--exit-code', head, '--', '.github/workflows', '.github/orca-zcode')
  Object.assign(process.env, {
    GIT_AUTHOR_NAME: 'github-actions[bot]',
    GIT_AUTHOR_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
    GIT_COMMITTER_NAME: 'github-actions[bot]',
    GIT_COMMITTER_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
    GIT_AUTHOR_DATE: timestamp,
    GIT_COMMITTER_DATE: timestamp
  })
  const commit = git(
    'commit-tree',
    git('write-tree'),
    '-p',
    head,
    '-m',
    `Sync Orca ${tag} (${upstream}) with ZCode enhancements`
  )
  git('checkout', '--detach', commit)
  return commit
}

const commit = merge()
console.log(`Prepared ${tag} at ${commit}`)
appendFileSync(process.env.GITHUB_OUTPUT, `commit=${commit}\n`)
