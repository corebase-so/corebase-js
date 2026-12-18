#!/usr/bin/env node
// Corebase's own code in the packages: features upstream does not have,
// kept in sdk/js/corebase/sources/<package>/ and copied over the generated
// package. sync-upstream.mjs calls this after it has rebuilt packages/; it
// can also be run alone to apply a change to these sources:
//
//   node scripts/corebase-additions.mjs
//
// What is added:
//   @corebase-so/corebase-js  src/migrate.ts (migrateFromPostgres and friends,
//                          exported from the package) and the
//                          corebase-migrate command (bin/).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export function addCorebaseSources() {
  const pkg = path.join(root, 'packages/core/corebase-js')
  copyTree(path.join(root, 'corebase/sources/corebase-js'), pkg)
  fs.chmodSync(path.join(pkg, 'bin/corebase-migrate.mjs'), 0o755)

  const index = path.join(pkg, 'src/index.ts')
  const marker = "// Corebase's own: moving a Postgres database into a project (src/migrate.ts)."
  let text = fs.readFileSync(index, 'utf8')
  const block = `${marker}
export {
  migrateFromPostgres,
  followMigration,
  checkMigration,
  startMigration,
  getMigration,
  cancelMigration,
  migrationPercent,
  MigrationError,
} from './migrate'
export type {
  MigrateFromPostgresOptions,
  FollowMigrationOptions,
  MigrationOptions,
  MigrationTarget,
  MigrationReport,
  MigrationCapacity,
  MigrationJob,
  MigrationNote,
  MigrationFailure,
} from './migrate'`
  // A block put there by an earlier run is replaced: the exports may have changed.
  const at = text.indexOf(marker)
  if (at >= 0) {
    const closing = "} from './migrate'"
    const end = text.indexOf(closing, text.indexOf('export type {', at))
    if (end < 0) throw new Error('index.ts: the migration exports are there but do not end as expected')
    text = text.slice(0, at) + block + text.slice(end + closing.length)
  } else {
    const anchor = "export { default as CorebaseClient } from './CorebaseClient'"
    if (!text.includes(anchor)) throw new Error('index.ts: no CorebaseClient export to put the migration exports after')
    text = text.replace(anchor, `${anchor}\n${block}`)
  }
  fs.writeFileSync(index, text)

  const manifest = path.join(pkg, 'package.json')
  const json = JSON.parse(fs.readFileSync(manifest, 'utf8'))
  json.bin = { 'corebase-migrate': 'bin/corebase-migrate.mjs' }
  if (!json.files.includes('bin')) json.files.splice(1, 0, 'bin')
  fs.writeFileSync(manifest, JSON.stringify(json, null, 2) + '\n')

  // Its test runs with the package's unit tests.
  for (const f of fs.readdirSync(path.join(root, 'corebase/corebase-js'))) {
    fs.copyFileSync(path.join(root, 'corebase/corebase-js', f), path.join(pkg, 'test/unit', `corebase.${f.replace(/^[A-Za-z]+\./, '')}`))
  }
}

function copyTree(src, dst) {
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name)
    const to = path.join(dst, entry.name)
    if (entry.isDirectory()) {
      fs.mkdirSync(to, { recursive: true })
      copyTree(from, to)
    } else {
      fs.copyFileSync(from, to)
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  addCorebaseSources()
  console.log('Corebase additions applied to packages/')
}
