import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { latestStableDesktopReleaseTag } from '../../config/scripts/release/versioning/latest-stable-release.mjs'

const fork = 'lt5227/orca'
const source = 'stablyai/orca'
const branch = 'orca-stackstone'

async function github(path) {
  const response = await fetch(`https://api.github.com/repos/${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {})
    },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000)
  })
  assert.ok(response.ok, `GitHub ${path}: HTTP ${response.status}`)
  return response.json()
}

function remoteCommit(repo, ref) {
  const output = execFileSync(
    'git',
    ['ls-remote', '--exit-code', `https://github.com/${repo}.git`, ref, `${ref}^{}`],
    { encoding: 'utf8' }
  )
  const refs = new Map(
    output
      .trim()
      .split('\n')
      .map((line) => {
        const [sha, name] = line.split('\t')
        return [name, sha]
      })
  )
  const sha = refs.get(`${ref}^{}`) ?? refs.get(ref)
  assert.match(sha, /^[a-f0-9]{40}$/)
  return sha
}

export function stableRelease(releases) {
  const tag = latestStableDesktopReleaseTag(releases.filter((item) => !item.prerelease))
  assert.ok(tag, 'No published stable desktop release found')
  const release = releases.find((item) => item.tag_name === tag)
  const dmg = release.assets.find((asset) => asset.name === 'orca-macos-arm64.dmg')
  assert.ok(dmg?.state === 'uploaded' && dmg.size > 0, `Missing arm64 DMG on ${tag}`)
  assert.match(dmg.digest, /^sha256:[0-9a-f]{64}$/)
  return { tag, digest: dmg.digest.slice(7) }
}

export function revisionFor(releases, tag, head, forced) {
  let revision = 0
  let published = null
  for (const release of releases) {
    const match = /^(v\d+\.\d+\.\d+)-stackstone\.([1-9]\d*)$/.exec(release.tag_name)
    if (match?.[1] !== tag || release.prerelease) {
      continue
    }
    const number = Number(match[2])
    assert.ok(Number.isSafeInteger(number))
    revision = Math.max(number, revision)
    if (!release.draft && (!published || number > published.number)) {
      published = { number, release }
    }
  }
  if (!forced && published) {
    const { release } = published
    const name = `Orca-Stackstone-${release.tag_name.slice(1)}-arm64.dmg`
    const files = new Set(
      release.assets.filter((a) => a.state === 'uploaded' && a.size > 0).map((a) => a.name)
    )
    if (files.has(name) && files.has(`${name}.sha256`) && head(release.tag_name)) {
      return null
    }
  }
  return revision + 1
}

async function plan() {
  const [official, releases] = await Promise.all([
    github(`${source}/releases?per_page=100`),
    github(`${fork}/releases?per_page=100`)
  ])
  const { tag, digest } = stableRelease(official)
  const head = remoteCommit(fork, `refs/heads/${branch}`)
  const revision = revisionFor(
    releases,
    tag,
    (published) => remoteCommit(fork, `refs/tags/${published}`) === head,
    process.env.REBUILD === 'true'
  )
  if (revision === null) {
    console.log(`${tag} is already published with the current enhancements.`)
    return
  }
  const upstream = remoteCommit(source, `refs/tags/${tag}`)
  const version = `${tag.slice(1)}-stackstone.${revision}`
  const result = { version, head, upstream, digest, tag, timestamp: new Date().toISOString() }
  console.log(result)
  appendFileSync(process.env.GITHUB_OUTPUT, `plan=${JSON.stringify(result)}\n`)
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  await plan()
}
