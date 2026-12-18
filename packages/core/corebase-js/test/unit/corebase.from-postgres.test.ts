// Corebase's own test (sdk/js/corebase/corebase-js/): the migration client
// against a stand-in for a project's /migrate/v1 endpoints.
import { MigrationError, followMigration, migrateFromPostgres, migrationPercent, type MigrationJob } from '../../src/index'

const job = (over: Partial<MigrationJob>): MigrationJob => ({
  id: 'j1', status: 'running', phase: 'copying_data', source: 'postgres://u:****@h/db', started_at: new Date().toISOString(),
  objects_total: 10, objects_pre: 6, objects_done: 6, tables_total: 4, tables_done: 2, rows_estimate: 1000, rows_done: 500,
  bytes_done: 1, tables: [], log: [], options: {}, ...over,
})

function stand_in(answers: Record<string, unknown[]>) {
  const calls: { method: string; path: string; auth: string | null; body: any }[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    const path = url.replace(/^.*\/migrate\/v1\//, '')
    const headers = init.headers as Record<string, string>
    calls.push({ method: init.method ?? 'GET', path, auth: headers.authorization, body: init.body ? JSON.parse(String(init.body)) : undefined })
    const queue = answers[`${init.method} ${path}`]
    const next = queue && queue.length > 1 ? queue.shift() : queue?.[0]
    const [status, body] = (next as [number, unknown]) ?? [404, { code: 'no', message: 'no stand-in answer' }]
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof globalThis.fetch
  return { fetch, calls }
}

const ready = { ready: true, blockers: [], warnings: [] }

test('migrates, following the job until it is done', async () => {
  const { fetch, calls } = stand_in({
    'POST check': [[200, ready]],
    'POST jobs': [[202, job({ phase: 'connecting', rows_done: 0 })]],
    'GET jobs/j1': [[200, job({})], [200, job({ status: 'succeeded', phase: 'done', rows_done: 1000 })]],
  })
  const seen: number[] = []
  const done = await migrateFromPostgres({
    url: 'https://p.corebase.so/', token: 'tok', source: 'postgres://u:p@h/db', sampleRows: 50, fetch, pollInterval: 1,
    onProgress: (_, percent) => seen.push(percent),
  })
  expect(done.status).toBe('succeeded')
  expect(seen[seen.length - 1]).toBe(100)
  expect(calls.every((c) => c.auth === 'Bearer tok')).toBe(true)
  expect(calls[1].body).toEqual({ source: 'postgres://u:p@h/db', options: { sample_rows: 50 } })
})

test('stops before starting when the check finds a problem', async () => {
  const { fetch, calls } = stand_in({
    'POST check': [[200, { ready: false, warnings: [], blockers: [{ code: 'target_not_empty', message: 'this project already has objects' }] }]],
  })
  const err = await migrateFromPostgres({ url: 'https://p', token: 't', source: 's', fetch }).catch((e) => e)
  expect(err).toBeInstanceOf(MigrationError)
  expect(err.code).toBe('blocked')
  expect(err.blockers[0].code).toBe('target_not_empty')
  expect(calls.map((c) => c.path)).toEqual(['check'])
})

test('a failed job rejects with what stopped it', async () => {
  const { fetch } = stand_in({
    'POST check': [[200, ready]],
    'POST jobs': [[202, job({})]],
    'GET jobs/j1': [[200, job({ status: 'failed', error: { code: 'copy_failed', message: 'duplicate key', object: 'TABLE auth.users' } })]],
  })
  const err = await migrateFromPostgres({ url: 'https://p', token: 't', source: 's', fetch, pollInterval: 1 }).catch((e) => e)
  expect(err.code).toBe('copy_failed')
  expect(err.object).toBe('TABLE auth.users')
  expect(err.job.status).toBe('failed')
})

test('a refused token says where to get a new one', async () => {
  const { fetch } = stand_in({ 'POST check': [[401, { code: 'unauthorized', message: 'x' }]] })
  const err = await migrateFromPostgres({ url: 'https://p', token: 't', source: 's', fetch }).catch((e) => e)
  expect(err.code).toBe('unauthorized')
  expect(err.message).toMatch(/dashboard/)
})

test('progress follows the phases', () => {
  expect(migrationPercent(job({ phase: 'connecting', rows_done: 0 }))).toBe(0)
  const half = migrationPercent(job({}))
  expect(half).toBeGreaterThan(40)
  expect(half).toBeLessThan(60)
  expect(migrationPercent(job({ phase: 'committing' }))).toBeGreaterThanOrEqual(95)
  expect(migrationPercent(job({ status: 'succeeded', phase: 'done' }))).toBe(100)
})

test('a read of the job that fails does not end a migration that is doing fine', async () => {
  // The network drops once and a gateway answers once in place of the project.
  const answers: Record<string, unknown[]> = {
    'POST check': [[200, ready]],
    'POST jobs': [[202, job({})]],
    'GET jobs/j1': [[502, 'bad gateway'], [200, job({ retries: 1 })], [200, job({ status: 'succeeded', phase: 'done', rows_done: 1000 })]],
  }
  const { fetch } = stand_in(answers)
  let dropped = false
  const flaky = (async (url: string, init: RequestInit) => {
    if (init.method === 'GET' && !dropped) {
      dropped = true
      throw new TypeError('fetch failed')
    }
    return fetch(url, init)
  }) as unknown as typeof globalThis.fetch
  const done = await migrateFromPostgres({ url: 'https://p', token: 't', source: 's', fetch: flaky, pollInterval: 1 })
  expect(dropped).toBe(true)
  expect(done.status).toBe('succeeded')
})

test('a migration started elsewhere is followed to its end', async () => {
  const { fetch, calls } = stand_in({
    'GET jobs/latest': [[200, job({ id: 'j7' })]],
    'GET jobs/j7': [[200, job({ id: 'j7', rows_done: 900 })], [200, job({ id: 'j7', status: 'succeeded', phase: 'done', rows_done: 1000 })]],
  })
  const seen: number[] = []
  const done = await followMigration({ url: 'https://p', token: 't', fetch }, 'latest', { pollInterval: 1, onProgress: (j) => seen.push(j.rows_done) })
  expect(done.status).toBe('succeeded')
  expect(seen).toEqual([500, 900, 1000])
  expect(calls.some((c) => c.method === 'POST')).toBe(false)
})

test('following stops when asked, and leaves the migration running', async () => {
  const { fetch, calls } = stand_in({ 'GET jobs/latest': [[200, job({})]], 'GET jobs/j1': [[200, job({})]] })
  const controller = new AbortController()
  const still = await followMigration({ url: 'https://p', token: 't', fetch }, 'latest', {
    pollInterval: 1,
    signal: controller.signal,
    onProgress: () => controller.abort(),
  })
  expect(still.status).toBe('running')
  expect(calls.some((c) => c.path.endsWith('/cancel'))).toBe(false)
})

test('an incremental migration asks for one, and its progress follows its own phases', async () => {
  const { fetch, calls } = stand_in({
    'POST check': [[200, { ...ready, incremental: true }]],
    'POST jobs': [[202, job({ phase: 'connecting', options: { incremental: true } })]],
    'GET jobs/j1': [[200, job({ status: 'succeeded', phase: 'done', options: { incremental: true }, tables_changed: 1, rows_inserted: 3 })]],
  })
  const done = await migrateFromPostgres({ url: 'https://p', token: 't', source: 's', incremental: true, fetch, pollInterval: 1 })
  expect(calls[0].body).toEqual({ source: 's', options: { incremental: true } })
  expect(calls[1].body).toEqual({ source: 's', options: { incremental: true } })
  expect(done.rows_inserted).toBe(3)
  const inc = { options: { incremental: true } }
  expect(migrationPercent(job({ ...inc, phase: 'comparing', tables_total: 10, tables_done: 5 }))).toBe(22)
  expect(migrationPercent(job({ ...inc, phase: 'copying_data', rows_estimate: 100, rows_done: 50 }))).toBe(65)
  expect(migrationPercent(job({ ...inc, phase: 'finishing' }))).toBe(90)
})

test('an older project, which ignores incremental, is told to update first', async () => {
  const { fetch, calls } = stand_in({ 'POST check': [[200, ready]] })
  const err = await migrateFromPostgres({ url: 'https://p', token: 't', source: 's', incremental: true, fetch }).catch((e) => e)
  expect(err).toBeInstanceOf(MigrationError)
  expect(err.code).toBe('needs_update')
  expect(calls.map((c) => c.path)).toEqual(['check'])
})
