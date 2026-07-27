#!/usr/bin/env node
import { existsSync, readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)))
const packagesDir = join(rootDir, 'packages')
const defaultOrder = ['js', 'react', 'vue', 'svelte', 'node']
const validPackages = new Set(
  readdirSync(packagesDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name),
)

const usage = `Usage:
  npm run publish -- --packages js react node [publish flags]
  npm run publish -- --all [publish flags]

Options:
  --packages <names...>  Package directories under packages/
  --all                 Publish all packages in dependency-friendly order
  --bump <type>         Version bump: patch, minor, major, prerelease, or none (default: minor)
  --no-bump             Same as --bump none
  --help                Show this help

Examples:
  npm run publish -- --packages js react node
  npm run publish -- --packages js --bump patch
  npm run publish -- --packages js --bump none --dry-run
  npm run publish -- --all --otp 123456

Any unrecognized flags are forwarded to npm publish.`

const args = process.argv.slice(2)
const selectedPackages = []
const publishArgs = []
let bump = 'minor'
let publishAll = false

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index]

  if (arg === '--help' || arg === '-h') {
    console.log(usage)
    process.exit(0)
  }

  if (arg === '--all') {
    publishAll = true
    continue
  }

  if (arg === '--no-bump') {
    bump = 'none'
    continue
  }

  if (arg === '--bump') {
    const value = args[index + 1]
    if (!value || value.startsWith('--')) {
      fail('--bump requires a value.')
    }
    bump = value
    index += 1
    continue
  }

  if (arg.startsWith('--bump=')) {
    bump = arg.slice('--bump='.length)
    continue
  }

  if (arg === '--packages') {
    let consumed = false
    while (args[index + 1] && !args[index + 1].startsWith('--')) {
      selectedPackages.push(...splitPackageNames(args[index + 1]))
      index += 1
      consumed = true
    }
    if (!consumed) {
      fail('--packages requires at least one package name.')
    }
    continue
  }

  if (arg.startsWith('--packages=')) {
    selectedPackages.push(...splitPackageNames(arg.slice('--packages='.length)))
    continue
  }

  publishArgs.push(arg)
}

if (publishAll && selectedPackages.length > 0) {
  fail('Use either --all or --packages, not both.')
}

if (!['patch', 'minor', 'major', 'prepatch', 'preminor', 'premajor', 'prerelease', 'none'].includes(bump)) {
  fail(`Unsupported --bump value "${bump}".`)
}

const packagesToPublish = publishAll
  ? defaultOrder.filter((name) => validPackages.has(name))
  : selectedPackages

if (packagesToPublish.length === 0) {
  fail('No packages selected.')
}

for (const packageName of packagesToPublish) {
  if (!validPackages.has(packageName)) {
    fail(`Unknown package "${packageName}". Valid packages: ${[...validPackages].sort().join(', ')}`)
  }

  const packageDir = join(packagesDir, packageName)
  if (!existsSync(join(packageDir, 'package.json'))) {
    fail(`Missing package.json for "${packageName}".`)
  }
}

console.log(`Publishing packages: ${packagesToPublish.join(', ')}`)
console.log(`Version bump: ${bump}`)
if (publishArgs.length > 0) {
  console.log(`npm publish args: ${publishArgs.join(' ')}`)
}

for (const packageName of packagesToPublish) {
  const packageDir = join(packagesDir, packageName)
  console.log(`\n==> @jixi/${packageName}`)

  if (bump !== 'none') {
    run('npm', ['version', bump, '--no-git-tag-version'], packageDir)
  }

  run('npm', ['run', 'build'], packageDir)
  run('npm', ['publish', ...publishArgs], packageDir)
}

function splitPackageNames(value) {
  return value
    .split(',')
    .map((name) => basename(name.trim()))
    .filter(Boolean)
}

function run(command, commandArgs, cwd) {
  const result = spawnSync(command, commandArgs, {
    cwd,
    stdio: 'inherit',
    shell: false,
  })

  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

function fail(message) {
  console.error(`Error: ${message}\n`)
  console.error(usage)
  process.exit(1)
}
