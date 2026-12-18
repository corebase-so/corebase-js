// Corebase's own addition to @corebase-so/corebase-js (not from upstream; added
// by scripts/corebase-additions.mjs): moving an existing Postgres database,
// a Supabase project's above all, into a Corebase project.
//
// The project's server does the work. It connects to the source itself,
// copies the schema, the rows and the users inside one transaction (a
// migration that fails leaves the project as it was), and reports how far
// it has come. These functions start it and follow it. They need the
// project's address and a migration token, made on the project's dashboard
// (Database → Migrate data → SDK); the project's API keys cannot start a
// migration.
//
// A migration does not depend on the program that started it. When that
// program ends, or loses its connection, the migration goes on in the
// project; followMigration takes it up again from anywhere.

export type MigrationOptions = {
  /** Copy auth.users and auth.identities. Default: yes, when the source has them. */
  auth?: boolean
  /** Copy at most this many rows of each table, plus every row they refer to. Default: all rows. */
  sampleRows?: number
  /** Only these of the source's own schemas. Default: all of them. */
  schemas?: string[]
  /**
   * Bring a project migrated before up to date with the source, just before
   * switching over: the tables are compared and only rows added, changed or
   * deleted in the source since are written. The source is the truth: rows it
   * no longer has are deleted from the project. What the source's schema has
   * gained since (tables, columns, and the other objects the project lacks)
   * is added first; what both have is left as the project has it.
   */
  incremental?: boolean
}

export type MigrationNote = { code: string; message: string; objects?: string[]; count?: number }

/**
 * Whether the project's server can take the data, worked out before anything
 * is copied. The server's numbers are zero where they could not be measured.
 */
export type MigrationCapacity = {
  data_bytes: number
  index_bytes: number
  /** Room needed on top while the migration runs: sorting the largest index, the write-ahead log. */
  work_bytes: number
  needed_bytes: number
  disk_bytes: number
  free_bytes: number
  memory_bytes: number
  cpus: number
  fits: boolean
  /** The disk the server should have for this data, when it does not fit or barely does. */
  recommended_disk_bytes?: number
}

export type MigrationReport = {
  source: { address: string; version: string; version_num: number; database: string; size_bytes: number; supabase: boolean }
  target: { version: string; conflicts: string[]; auth_users: number }
  schemas: string[]
  tables: { schema: string; name: string; rows_estimate: number; bytes: number }[]
  auth: { present: boolean; users: number; identities: number; migrate: boolean }
  extensions: { name: string; schema: string; version: string; action: string; into?: string }[]
  roles_created: string[]
  realtime_tables: string[]
  auth_triggers: string[]
  objects: number
  sample_rows: number
  /** The report of an incremental migration (a project from 0.6.0 on). */
  incremental?: boolean
  /**
   * Incremental (a project from 0.9.0 on): what the source's schema has
   * gained and is added to the project first. Absent when nothing is.
   */
  creates?: { tables: string[]; columns: string[]; others: string[]; enum_values: string[] }
  capacity?: MigrationCapacity
  blockers: MigrationNote[]
  warnings: MigrationNote[]
  ready: boolean
}

export type MigrationFailure = {
  code: string
  message: string
  detail?: string
  hint?: string
  object?: string
  statement?: string
  blockers?: MigrationNote[]
}

export type MigrationJob = {
  id: string
  status: 'running' | 'succeeded' | 'failed' | 'canceled'
  phase: string
  source: string
  started_at: string
  finished_at?: string
  /** Which start of the migration this is: it starts over by itself when the source is lost altogether. */
  attempt?: number
  /** Tables read again after the connection to the source broke during their copy. */
  retries?: number
  bytes_estimate?: number
  copy_started_at?: string
  objects_total: number
  objects_pre: number
  objects_done: number
  tables_total: number
  tables_done: number
  rows_estimate: number
  rows_done: number
  bytes_done: number
  current?: string
  tables: {
    name: string
    rows: number
    ms: number
    /** Incremental: rows of the project's table replaced by the rows read. */
    removed?: number
    /** Incremental, for a table with a primary key: what changed, row by row. */
    changes?: { inserted: number; updated: number; deleted: number }
  }[]
  /** Incremental: tables found to differ, and the rows written into them. */
  tables_changed?: number
  rows_inserted?: number
  rows_updated?: number
  rows_deleted?: number
  log: { at: string; text: string }[]
  error?: MigrationFailure
  report?: MigrationReport
  options: { auth?: boolean; sample_rows?: number; schemas?: string[]; incremental?: boolean }
}

/** Where to migrate into: the project's address and a migration token. */
export type MigrationTarget = {
  url: string
  token: string
  fetch?: typeof fetch
}

export class MigrationError extends Error {
  code: string
  hint?: string
  detail?: string
  object?: string
  statement?: string
  blockers?: MigrationNote[]
  /** The job, when one was started. */
  job?: MigrationJob
  /** The check's report, when the check stopped it. */
  report?: MigrationReport

  constructor(failure: MigrationFailure, extra: { job?: MigrationJob; report?: MigrationReport } = {}) {
    super(failure.message)
    this.name = 'MigrationError'
    this.code = failure.code
    this.hint = failure.hint
    this.detail = failure.detail
    this.object = failure.object
    this.statement = failure.statement
    this.blockers = failure.blockers
    this.job = extra.job
    this.report = extra.report
  }
}

function wire(options: MigrationOptions = {}) {
  const out: Record<string, unknown> = {}
  if (options.auth !== undefined) out.auth = options.auth
  if (options.sampleRows) out.sample_rows = options.sampleRows
  if (options.schemas?.length) out.schemas = options.schemas
  if (options.incremental) out.incremental = true
  return out
}

async function call<T>(target: MigrationTarget, method: string, path: string, body?: unknown): Promise<T> {
  const f = target.fetch ?? fetch
  const res = await f(target.url.replace(/\/+$/, '') + '/migrate/v1/' + path, {
    method,
    headers: {
      authorization: 'Bearer ' + target.token,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const payload = await res.json().catch(() => null)
  if (!res.ok) {
    if (res.status === 401) {
      throw new MigrationError({
        code: 'unauthorized',
        message: 'the migration token was refused: make a new one on the project dashboard (Database → Migrate data → SDK)',
      })
    }
    throw new MigrationError(
      payload && typeof payload.message === 'string'
        ? payload
        : { code: 'failed', message: `the project answered ${res.status}` }
    )
  }
  return payload as T
}

/** Works out what a migration from the source would do, and changes nothing. */
export async function checkMigration(target: MigrationTarget, source: string, options?: MigrationOptions) {
  const report = await call<MigrationReport>(target, 'POST', 'check', { source, options: wire(options) })
  // A project from before incremental migrations ignores the option and
  // answers about a full migration instead.
  if (options?.incremental && !report.incremental) throw new MigrationError(NEEDS_UPDATE, { report })
  return report
}

const NEEDS_UPDATE: MigrationFailure = {
  code: 'needs_update',
  message:
    'this project runs a version without incremental migration (it came in 0.6.0); update the project first (Project Settings → General → Update project), then migrate again',
}

/** Starts a migration and returns at once; follow it with getMigration. */
export async function startMigration(target: MigrationTarget, source: string, options?: MigrationOptions) {
  const job = await call<MigrationJob>(target, 'POST', 'jobs', { source, options: wire(options) })
  if (options?.incremental && !job.options?.incremental) {
    // An older project started a full migration in its place: stop it.
    await cancelMigration(target, job.id).catch(() => undefined)
    throw new MigrationError(NEEDS_UPDATE, { job })
  }
  return job
}

/** Reads a job; "latest" is the project's last one. */
export function getMigration(target: MigrationTarget, id = 'latest') {
  return call<MigrationJob>(target, 'GET', 'jobs/' + encodeURIComponent(id))
}

/** Stops a running job. Its transaction is rolled back: the project stays as it was. */
export function cancelMigration(target: MigrationTarget, id: string) {
  return call<MigrationJob>(target, 'POST', 'jobs/' + encodeURIComponent(id) + '/cancel')
}

// The phases of a job, in order, and how much of the whole each one is.
const PHASES: [string, number][] = [
  ['connecting', 2],
  ['planning', 5],
  ['creating_schema', 8],
  ['choosing_rows', 5],
  ['copying_data', 65],
  ['creating_indexes', 10],
  ['finishing', 3],
  ['committing', 2],
]

// The phases of an incremental migration. The two that create things are
// gone through only when the source's schema has gained something.
const INCREMENTAL_PHASES: [string, number][] = [
  ['connecting', 2],
  ['planning', 3],
  ['creating_schema', 5],
  ['comparing', 35],
  ['copying_data', 50],
  ['creating_indexes', 5],
  ['finishing', 7],
  ['committing', 3],
]

/** How far a job has come, 0 to 100. */
export function migrationPercent(job: MigrationJob): number {
  if (job.status === 'succeeded') return 100
  const phases = job.options?.incremental
    ? INCREMENTAL_PHASES.filter(([id]) => job.objects_total > 0 || (id !== 'creating_schema' && id !== 'creating_indexes'))
    : PHASES.filter(([id]) => id !== 'choosing_rows' || (job.options?.sample_rows ?? 0) > 0)
  const total = phases.reduce((s, [, w]) => s + w, 0)
  let done = 0
  for (const [id, weight] of phases) {
    if (id === job.phase) {
      let inside = 0
      if (id === 'comparing') {
        inside = job.tables_total > 0 ? job.tables_done / job.tables_total : 0
      } else if (id === 'copying_data' && job.options?.incremental) {
        inside = job.rows_estimate > 0 ? job.rows_done / job.rows_estimate : 0
      } else if (id === 'copying_data') {
        inside = job.rows_estimate > 0 ? job.rows_done / job.rows_estimate : job.tables_total > 0 ? job.tables_done / job.tables_total : 0
      } else if (id === 'creating_schema') {
        inside = job.objects_pre > 0 ? job.objects_done / job.objects_pre : 0
      } else if (id === 'creating_indexes') {
        const after = job.objects_total - job.objects_pre
        inside = after > 0 ? (job.objects_done - job.objects_pre) / after : 0
      }
      done += weight * Math.max(0, Math.min(1, inside))
      break
    }
    done += weight
  }
  return Math.max(0, Math.min(99, Math.floor((done / total) * 100)))
}

export type FollowMigrationOptions = {
  /** Called every time the job is read while it runs. */
  onProgress?: (job: MigrationJob, percent: number) => void
  /** How often the job is read. Default: one second. */
  pollInterval?: number
  /** Aborting stops following. The migration itself goes on. */
  signal?: AbortSignal
}

// Reading the job may fail while the migration is doing fine: this program's
// network, or the project's API service restarting. Reads are tried again
// for this long before the job is given up as out of reach.
const OUT_OF_REACH_AFTER = 10 * 60 * 1000

// passing says a failed read says nothing about the migration: the network,
// or a gateway answering in place of the project. What the project itself
// answers (no such job, a refused token) is not.
function passing(err: unknown): boolean {
  return !(err instanceof MigrationError) || err.code === 'failed'
}

async function follow(
  target: MigrationTarget,
  job: MigrationJob,
  options: FollowMigrationOptions,
  stopped: () => boolean
): Promise<MigrationJob> {
  const every = options.pollInterval ?? 1000
  let failingSince = 0
  options.onProgress?.(job, migrationPercent(job))
  while (job.status === 'running' && !stopped()) {
    await new Promise((resolve) => setTimeout(resolve, every))
    try {
      job = await getMigration(target, job.id)
      failingSince = 0
    } catch (err) {
      if (!passing(err)) throw err
      failingSince ||= Date.now()
      if (Date.now() - failingSince > OUT_OF_REACH_AFTER) {
        throw new MigrationError(
          {
            code: 'out_of_reach',
            message:
              'the project has not answered for ten minutes. The migration runs on its server and may well be going on: follow it again (followMigration, or corebase-migrate --follow), or look at the project dashboard',
          },
          { job }
        )
      }
      continue
    }
    options.onProgress?.(job, migrationPercent(job))
  }
  return job
}

function finished(job: MigrationJob, report?: MigrationReport): MigrationJob {
  if (job.status !== 'succeeded' && job.status !== 'running') {
    throw new MigrationError(job.error ?? { code: job.status, message: 'the migration ' + job.status }, { job, report })
  }
  return job
}

/**
 * Follows a migration that was started before, the project's last one by
 * default, until it is over. Resolves with the finished job; rejects with a
 * MigrationError when it failed or was canceled. Aborting the signal stops
 * following and resolves with the job as it is, still running.
 *
 * @example
 * ```ts
 * const job = await followMigration({ url, token }, 'latest', {
 *   onProgress: (job, percent) => console.log(percent, job.phase),
 * })
 * ```
 */
export async function followMigration(
  target: MigrationTarget,
  id = 'latest',
  options: FollowMigrationOptions = {}
): Promise<MigrationJob> {
  let stop = options.signal?.aborted ?? false
  const onAbort = () => {
    stop = true
  }
  options.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    return finished(await follow(target, await getMigration(target, id), options, () => stop))
  } finally {
    options.signal?.removeEventListener('abort', onAbort)
  }
}

export type MigrateFromPostgresOptions = MigrationTarget &
  MigrationOptions & {
    /** The database to migrate from: postgres://user:password@host:5432/postgres */
    source: string
    /** Check first and stop on anything that would stop the migration. Default: true. */
    check?: boolean
    /** Called with the report of the check, before the migration starts. */
    onCheck?: (report: MigrationReport) => void
    /** Called every time the job is read while it runs. */
    onProgress?: (job: MigrationJob, percent: number) => void
    /** How often the job is read. Default: one second. */
    pollInterval?: number
    /** Aborting cancels the migration. */
    signal?: AbortSignal
  }

/**
 * Migrates a Postgres database into the project and waits until it is done.
 * Resolves with the finished job; rejects with a MigrationError when the
 * check finds a problem, or the migration fails or is canceled.
 *
 * The migration runs on the project's server. If this program ends before
 * it is done, it goes on all the same: take it up again with followMigration.
 *
 * @example
 * ```ts
 * import { migrateFromPostgres } from '@corebase-so/corebase-js'
 *
 * const job = await migrateFromPostgres({
 *   url: 'https://<project>.corebase.so',
 *   token: process.env.COREBASE_MIGRATION_TOKEN!,
 *   source: process.env.SOURCE_DATABASE_URL!,
 *   onProgress: (job, percent) => console.log(percent, job.phase, job.rows_done),
 * })
 *
 * // Later, just before switching over: only what changed in the source since.
 * await migrateFromPostgres({ url, token, source, incremental: true })
 * ```
 */
export async function migrateFromPostgres(options: MigrateFromPostgresOptions): Promise<MigrationJob> {
  const target: MigrationTarget = { url: options.url, token: options.token, fetch: options.fetch }
  let report: MigrationReport | undefined
  if (options.check !== false) {
    report = await checkMigration(target, options.source, options)
    options.onCheck?.(report)
    if (!report.ready) {
      const first = report.blockers[0]
      throw new MigrationError(
        { code: 'blocked', message: 'the migration cannot start: ' + (first?.message ?? 'the check found a problem'), blockers: report.blockers },
        { report }
      )
    }
  }
  const job = await startMigration(target, options.source, options)
  let canceling = false
  const cancel = () => {
    if (!canceling) {
      canceling = true
      cancelMigration(target, job.id).catch(() => undefined)
    }
  }
  options.signal?.addEventListener('abort', cancel, { once: true })
  try {
    // Followed until it is over: a canceled job stops running by itself.
    return finished(await follow(target, job, options, () => false), report)
  } finally {
    options.signal?.removeEventListener('abort', cancel)
  }
}
