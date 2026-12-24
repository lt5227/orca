import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse } from 'yaml'

const sync = 'orca-stackstone-sync.yml'
const protectedFiles = [
  'fork/check.mjs',
  'workflows/fork-policy.yml',
  'workflows/orca-zcode-release.yml',
  'orca-zcode/plan.mjs',
  'orca-zcode/integrate.mjs',
  'orca-zcode/publish.sh'
]

function read(root, file) {
  let path = root
  for (const part of ['.github', ...file.split('/')]) {
    path = join(path, part)
    if (lstatSync(path).isSymbolicLink()) {
      throw new Error(`Unexpected symlink: ${path}`)
    }
  }
  return readFileSync(path, 'utf8')
}

function fingerprints(root) {
  const files = [...protectedFiles]
  if (existsSync(join(root, '.github', 'workflows', sync))) {
    files.push(`workflows/${sync}`)
  }
  return Object.fromEntries(
    files.map((file) => {
      const text = read(root, file).replaceAll('\r\n', '\n')
      return [file, createHash('sha256').update(text).digest('hex')]
    })
  )
}

function workflows(root) {
  const result = new Map()
  for (const file of readdirSync(join(root, '.github', 'workflows'))) {
    if (!/\.ya?ml$/i.test(file)) {
      continue
    }
    const { on } = parse(read(root, `workflows/${file}`))
    const events = typeof on === 'string' ? [on] : on
    if (Array.isArray(events)) {
      result.set(file, Object.fromEntries(events.map((event) => [event, null])))
    } else if (events && typeof events === 'object') {
      result.set(file, events)
    } else {
      throw new Error(`${file}: invalid workflow triggers`)
    }
  }
  return result
}

function check(base, candidate) {
  const errors = []
  const current = workflows(candidate)
  for (const [file, events] of current) {
    if (file !== sync && Object.hasOwn(events, 'schedule')) {
      errors.push(`${file}: remove the scheduled trigger`)
    }
  }
  for (const [file, previous] of workflows(base)) {
    const next = current.get(file)
    for (const event of ['pull_request', 'pull_request_target', 'workflow_dispatch']) {
      if (Object.hasOwn(previous, event) && (!next || !Object.hasOwn(next, event))) {
        errors.push(`${file}: restore ${event}`)
      }
    }
    for (const input of Object.keys(previous.workflow_dispatch?.inputs ?? {})) {
      if (!Object.hasOwn(next?.workflow_dispatch?.inputs ?? {}, input)) {
        errors.push(`${file}: restore manual input ${input}`)
      }
    }
  }

  const expected = JSON.parse(read(candidate, 'fork/protected-files.json'))
  const actual = fingerprints(candidate)
  if (!isDeepStrictEqual(expected, actual)) {
    const changed = Object.keys(actual).filter((file) => expected[file] !== actual[file])
    errors.push(
      `Review protected file changes against .github/fork/README.md: ${changed.join(', ')}`
    )
  }
  if (errors.length) {
    throw new Error(errors.join('\n'))
  }
  console.log(
    `Checked ${current.size} workflows and ${Object.keys(actual).length} protected files.`
  )
}

const [base, candidate] = process.argv.slice(2)
if (base === '--fingerprints') {
  console.log(JSON.stringify(fingerprints('.'), null, 2))
} else if (base && candidate) {
  check(base, candidate)
} else {
  throw new Error('Expected baseline and candidate directories or --fingerprints')
}
