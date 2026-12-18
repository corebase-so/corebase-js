#!/usr/bin/env node
// Publishes every package to npm, dependencies first. Run it after
// `npm run build` and `npm login`. A version that is already on npm is
// skipped, so the script can be run again after a failure.
//
//   npm run release              # publish
//   npm run release -- --dry-run # show what would be uploaded
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PUBLISHED } from './pack.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dryRun = process.argv.includes('--dry-run')

for (const dir of PUBLISHED) {
  const cwd = path.join(root, dir)
  const { name, version } = JSON.parse(fs.readFileSync(path.join(cwd, 'package.json'), 'utf8'))
  if (dir !== 'packages/phoenix' && !fs.existsSync(path.join(cwd, 'dist'))) {
    throw new Error(`${name} has no dist/; run npm run build first`)
  }
  let published = false
  try {
    published = execFileSync('npm', ['view', `${name}@${version}`, 'version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === version
  } catch {}
  if (published) {
    console.log(`${name}@${version} is already on npm, skipped`)
    continue
  }
  console.log(`\n== publish ${name}@${version}`)
  execFileSync('npm', ['publish', '--access', 'public', ...(dryRun ? ['--dry-run'] : [])], { cwd, stdio: 'inherit' })
}
