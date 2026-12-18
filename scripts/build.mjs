#!/usr/bin/env node
// Builds every package, dependencies first.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// @corebase-so/phoenix ships prebuilt files; nothing to build.
export const ORDER = [
  'packages/shared/tracing',
  'packages/core/postgrest-js',
  'packages/core/auth-js',
  'packages/core/realtime-js',
  'packages/core/storage-js',
  'packages/core/corebase-js',
  'packages/ssr',
]

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const dir of ORDER) {
    console.log(`\n== build ${dir}`)
    execFileSync('npm', ['run', 'build'], { cwd: path.join(root, dir), stdio: 'inherit' })
  }
}
