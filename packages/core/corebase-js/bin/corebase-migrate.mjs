#!/usr/bin/env node
// corebase-migrate: moves a Postgres database (a Supabase project's above
// all) into a Corebase project, with a progress bar. Corebase's own addition
// to @corebase-so/corebase-js (see src/migrate.ts).
//
//   COREBASE_URL=https://<project>.corebase.so \
//   COREBASE_MIGRATION_TOKEN=<token from the dashboard> \
//   npx -p @corebase-so/corebase-js corebase-migrate --from "postgres://..."

import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'
import { checkMigration, followMigration, getMigration, migrateFromPostgres, startMigration, MigrationError } from '../dist/index.mjs'

const usage = `Usage: corebase-migrate --from <postgres://...> [options]
       corebase-migrate --follow

Moves a Postgres database (a Supabase project's above all) into a Corebase
project: schema, rows and users, inside one transaction. The project's
server does the work; it must be able to reach the source. Once started the
migration does not need this command: if the terminal closes or the network
drops it goes on, and --follow shows it again.

Options:
  --from <url>         the database to migrate from      (or SOURCE_DATABASE_URL)
  --url <url>          the Corebase project's address     (or COREBASE_URL)
  --token <token>      a migration token from the project's dashboard,
                       Database → Migrate data → SDK      (or COREBASE_MIGRATION_TOKEN)
  --sample-rows <n>    copy at most n rows of each table, plus every row they refer to
  --incremental        bring a project migrated before up to date: compare the
                       tables and write only what was added, changed or deleted
                       in the source since (the source is the truth)
  --schema <name>      only this schema of the source (repeatable)
  --no-auth            leave the users (auth.users) behind
  --check              only check, migrate nothing
  --detach             start the migration and return at once
  --follow             follow the project's last migration, started here or
                       on the dashboard; Ctrl-C stops following, not the migration
  -y, --yes            start without asking
  -h, --help`

const { values: args } = parseArgs({
  options: {
    from: { type: 'string' },
    url: { type: 'string' },
    token: { type: 'string' },
    'sample-rows': { type: 'string' },
    schema: { type: 'string', multiple: true },
    'no-auth': { type: 'boolean' },
    check: { type: 'boolean' },
    detach: { type: 'boolean' },
    incremental: { type: 'boolean' },
    follow: { type: 'boolean' },
    yes: { type: 'boolean', short: 'y' },
    help: { type: 'boolean', short: 'h' },
  },
})
if (args.help) {
  console.log(usage)
  process.exit(0)
}
const source = args.from ?? process.env.SOURCE_DATABASE_URL
const url = args.url ?? process.env.COREBASE_URL
const token = args.token ?? process.env.COREBASE_MIGRATION_TOKEN
if (!url || !token || (!source && !args.follow)) {
  console.error(usage)
  console.error(`\n${args.follow ? '--url and --token' : '--from, --url and --token'} (or their environment variables) are ${args.follow ? 'both' : 'all'} needed.`)
  process.exit(2)
}
const sampleRows = args['sample-rows'] ? Number(args['sample-rows']) : undefined
if (sampleRows !== undefined && !(sampleRows > 0)) {
  console.error('--sample-rows must be a positive number')
  process.exit(2)
}
const options = { auth: args['no-auth'] ? false : undefined, sampleRows, schemas: args.schema, incremental: args.incremental }
const target = { url, token }
const tty = process.stdout.isTTY
const n = (v) => Number(v ?? 0).toLocaleString('en-US')
const size = (b) => {
  const units = ['B', 'kB', 'MB', 'GB', 'TB']
  let v = Number(b ?? 0)
  let i = 0
  while (v >= 1024 && i < units.length - 1) (v /= 1024), i++
  return `${v < 10 && i > 0 ? v.toFixed(1) : Math.round(v)} ${units[i]}`
}
const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const phaseText = {
  connecting: 'connecting',
  planning: 'reading the schema',
  comparing: 'comparing tables',
  creating_schema: 'creating tables',
  choosing_rows: 'choosing rows',
  copying_data: 'copying rows',
  creating_indexes: 'keys and indexes',
  finishing: 'finishing',
  committing: 'committing',
  done: 'done',
}

function printReport(r) {
  const rows = r.tables.reduce((s, t) => s + t.rows_estimate, 0)
  console.log(`source:  ${r.source.address}`)
  console.log(`         ${r.source.supabase ? 'Supabase, ' : ''}Postgres ${r.source.version.split(' ')[0]}, ${size(r.source.size_bytes)}`)
  console.log(`schemas: ${r.schemas.join(', ') || '-'}`)
  console.log(`tables:  ${n(r.tables.length)} (about ${n(rows)} rows)${r.sample_rows ? `, at most ${n(r.sample_rows)} rows each plus what they refer to` : ''}${r.incremental ? ', compared with the project\'s' : ''}`)
  if (!r.incremental) console.log(`objects: ${n(r.objects)} definitions`)
  if (r.creates) {
    const c = r.creates
    console.log(`adds:    ${n(c.tables.length)} tables, ${n(c.columns.length)} columns, ${n(c.others.length)} other objects, ${n(c.enum_values.length)} enum values the source has gained`)
    for (const name of [...c.tables, ...c.columns, ...c.others, ...c.enum_values].slice(0, 30)) console.log(`         ${name}`)
  }
  if (r.auth.present) console.log(`users:   ${n(r.auth.users)}${r.auth.migrate ? '' : ' (left behind)'}`)
  const c = r.capacity
  if (c && c.disk_bytes > 0) {
    console.log(`room:    needs about ${size(c.needed_bytes)}; ${size(c.free_bytes)} of the project server's ${size(c.disk_bytes)} disk is free`)
  }
  const made = r.extensions.filter((e) => e.action.startsWith('create')).map((e) => e.name)
  if (made.length) console.log(`creates extensions: ${made.join(', ')}`)
  if (r.roles_created.length) console.log(`creates roles (no login): ${r.roles_created.join(', ')}`)
  for (const w of r.warnings) console.log(`warning: ${w.message}${w.count ? ` (${n(w.count)})` : ''}`)
  for (const b of r.blockers) {
    console.log(`PROBLEM: ${b.message}`)
    for (const o of (b.objects ?? []).slice(0, 10)) console.log(`         ${o}`)
  }
}

let lastLine = ''
function draw(job, percent) {
  const width = 30
  const filled = Math.round((percent / 100) * width)
  const bar = '█'.repeat(filled) + '░'.repeat(width - filled)
  const rows = job.rows_estimate > 0 ? `${n(job.rows_done)}/${n(job.rows_estimate)} rows` : `${n(job.rows_done)} rows`
  const what = phaseText[job.phase] ?? job.phase
  const again = `${(job.attempt ?? 1) > 1 ? `  attempt ${job.attempt}` : ''}${job.retries ? `  ${job.retries} tables read again` : ''}`
  const line = `[${bar}] ${String(percent).padStart(3)}%  ${what.padEnd(17)} ${rows}  ${size(job.bytes_done)}  ${clock(Date.now() - Date.parse(job.started_at))}${again}${job.current ? '  ' + job.current : ''}`
  if (tty) {
    const cols = process.stdout.columns || 120
    process.stdout.write('\r' + line.slice(0, cols - 1).padEnd(Math.min(cols - 1, lastLine.length)))
    lastLine = line.slice(0, cols - 1)
  } else if (what !== lastLine) {
    console.log(`${String(percent).padStart(3)}%  ${what}  ${rows}`)
    lastLine = what
  }
}

function printDone(job) {
  if (job.options?.incremental) {
    console.log(`\ncompared ${n(job.tables_total)} tables in ${clock(Date.parse(job.finished_at) - Date.parse(job.started_at))}: ${n(job.tables_changed ?? 0)} differed`)
    if (job.tables_changed) console.log(`${n(job.rows_inserted ?? 0)} rows new, ${n(job.rows_updated ?? 0)} changed, ${n(job.rows_deleted ?? 0)} deleted`)
    for (const t of job.tables) {
      const what = t.changes ? `+${n(t.changes.inserted)} ~${n(t.changes.updated)} -${n(t.changes.deleted)}` : `${n(t.rows)} rows copied again`
      console.log(`  ${t.name.padEnd(48)} ${what}`)
    }
    return
  }
  console.log(`\nmigrated ${n(job.tables.length)} tables, ${n(job.rows_done)} rows in ${clock(Date.parse(job.finished_at) - Date.parse(job.started_at))}`)
  for (const t of job.tables) console.log(`  ${t.name.padEnd(48)} ${n(t.rows).padStart(12)} rows`)
}

try {
  if (args.follow) {
    const controller = new AbortController()
    process.once('SIGINT', () => controller.abort())
    const first = await getMigration(target)
    console.log(`migration ${first.id} from ${first.source}, started ${first.started_at}\n`)
    const job = await followMigration(target, first.id, { signal: controller.signal, onProgress: draw })
    if (tty) process.stdout.write('\n')
    if (job.status === 'running') {
      console.log('\nstopped following; the migration goes on in the project. See it again with --follow.')
      process.exit(0)
    }
    printDone(job)
    process.exit(0)
  }
  const report = await checkMigration(target, source, options)
  printReport(report)
  if (!report.ready) process.exit(1)
  if (args.check) process.exit(0)
  if (!args.yes) {
    if (!process.stdin.isTTY) {
      console.error('\nadd --yes to start without asking')
      process.exit(2)
    }
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await rl.question('\nStart the migration? [y/N] ')
    rl.close()
    if (!/^y(es)?$/i.test(answer.trim())) process.exit(1)
  }
  console.log('')
  if (args.detach) {
    const job = await startMigration(target, source, options)
    console.log(`migration ${job.id} started; it runs in the project. Follow it with: corebase-migrate --follow`)
    process.exit(0)
  }
  console.log('The migration runs in the project: if this terminal closes it goes on (see it again with --follow). Ctrl-C cancels it.\n')
  const controller = new AbortController()
  process.once('SIGINT', () => {
    process.stdout.write('\ncanceling; the project is left as it was ...\n')
    controller.abort()
  })
  const job = await migrateFromPostgres({ ...target, ...options, source, check: false, signal: controller.signal, onProgress: draw })
  if (tty) process.stdout.write('\n')
  printDone(job)
} catch (err) {
  if (tty && lastLine) process.stdout.write('\n')
  if (err instanceof MigrationError) {
    console.error(`\nfailed: ${err.message}`)
    if (err.object) console.error(`  at:     ${err.object}`)
    if (err.detail) console.error(`  detail: ${err.detail}`)
    if (err.hint) console.error(`  hint:   ${err.hint}`)
    for (const b of err.blockers ?? []) console.error(`  ${b.message}`)
    if (err.job && err.code !== 'out_of_reach') console.error('nothing was changed in the project.')
  } else {
    console.error(`\nfailed: ${err?.message ?? err}`)
  }
  process.exit(1)
}
