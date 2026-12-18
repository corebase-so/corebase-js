#!/usr/bin/env node
// Packs every publishable package into .pack/, the exact files npm publish
// would upload. Tests install these tarballs, so what is tested is what ships.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, '.pack')

export const PUBLISHED = [
  'packages/phoenix',
  'packages/core/postgrest-js',
  'packages/core/auth-js',
  'packages/core/realtime-js',
  'packages/core/storage-js',
  'packages/core/corebase-js',
  'packages/ssr',
]

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.rmSync(out, { recursive: true, force: true })
  fs.mkdirSync(out)
  for (const dir of PUBLISHED) {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, dir, 'package.json'), 'utf8'))
    if (!fs.existsSync(path.join(root, dir, 'dist')) && dir !== 'packages/phoenix') {
      throw new Error(`${pkg.name} has no dist/; run npm run build first`)
    }
    const [info] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', out], { cwd: path.join(root, dir) }))
    console.log(`${info.filename}  ${info.entryCount} files  ${(info.size / 1024).toFixed(0)} kB`)
  }
}
