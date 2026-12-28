import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { latestStableDesktopReleaseTag } from '../../config/scripts/release/versioning/latest-stable-release.mjs'

const fork = 'lt5227/orca'
const source = 'stablyai/orca'
const branch = 'orca-stackstone'

async function github(path, { allowMissing = false } = {}) {
  const response = await fetch(`https://api.github.com/repos/${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      ...(process.env.GH_TOKEN ? { Authorization: `Bearer ${process.env.GH_TOKEN}` } : {})
    },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000)
  })
  if (allowMissing && response.status === 404) {
    return null
  }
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

export function stableTag(releases) {
  const tag = latestStableDesktopReleaseTag(releases.filter((item) => !item.prerelease))
  assert.ok(tag, 'No published stable desktop release found')
  return tag
}

export function stableRelease(releases) {
  const tag = stableTag(releases)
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

export function nextStableTag(releases, pin) {
  const tag = stableTag(releases)
  const latest = latestStableDesktopReleaseTag([{ tag_name: tag }, { tag_name: pin.tag }])
  return latest === tag && tag !== pin.tag ? tag : null
}

async function upstreamPin(head, sync) {
  const file = await github(`${fork}/contents/config/orca-zcode-upstream.json?ref=${head}`, {
    allowMissing: sync
  })
  if (file === null) {
    // A rebuilt branch may lack a pin. Its version alone cannot prove the merge base.
    const manifest = await github(`${fork}/contents/package.json?ref=${head}`)
    const { version } = JSON.parse(Buffer.from(manifest.content, 'base64').toString('utf8'))
    assert.match(version, /^\d+\.\d+\.\d+$/)
    const tag = `v${version}`
    const commit = remoteCommit(source, `refs/tags/${tag}`)
    const comparison = await github(`${fork}/compare/${commit}...${head}?per_page=1`)
    assert.equal(comparison.merge_base_commit?.sha, commit, `${tag} is not an ancestor of ${head}`)
    console.log(`Verified unpinned baseline ${tag} (${commit}) for ${head}`)
    return { tag, commit }
  }
  const pin = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'))
  assert.match(pin.tag, /^v\d+\.\d+\.\d+$/)
  assert.match(pin.commit, /^[a-f0-9]{40}$/)
  assert.equal(remoteCommit(source, `refs/tags/${pin.tag}`), pin.commit, 'Stable tag moved')
  return { tag: pin.tag, commit: pin.commit }
}

async function plan() {
  const head = remoteCommit(fork, `refs/heads/${branch}`)
  const pin = await upstreamPin(head, process.argv[2] === 'sync')
  if (process.argv[2] === 'sync') {
    const tag = nextStableTag(await github(`${source}/releases?per_page=100`), pin)
    if (!tag) {
      console.log(`No newer stable desktop release than ${pin.tag}.`)
      return
    }
    const upstream = remoteCommit(source, `refs/tags/${tag}`)
    output({ head, previous: pin, upstream, tag, timestamp: new Date().toISOString() })
    return
  }
  assert.equal(process.argv[2], 'package')
  const { tag, digest } = stableRelease([await github(`${source}/releases/tags/${pin.tag}`)])
  assert.equal(tag, pin.tag)
  const releases = await github(`${fork}/releases?per_page=100`)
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
  const version = `${tag.slice(1)}-stackstone.${revision}`
  output({ version, head, digest, tag })
}

function output(result) {
  console.log(result)
  appendFileSync(process.env.GITHUB_OUTPUT, `plan=${JSON.stringify(result)}\n`)
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  await plan()
}
