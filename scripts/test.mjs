#!/usr/bin/env node
// Runs upstream's own tests that need no server. The tests that drive a real
// Corebase project are in test/compat at the root of the repository.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const SUITES = [
  ['packages/core/corebase-js', ['jest', '--runInBand', 'test/unit']],
  ['packages/core/realtime-js', ['vitest', 'run']],
  ['packages/ssr', ['vitest', 'run']],
  ['packages/core/auth-js', ['jest', '--runInBand', '--coverage=false',
    'test/helpers.test.ts', 'test/base64url.test.ts', 'test/errors.test.ts', 'test/fetch.test.ts',
    'test/webauthn.helpers.test.ts', 'test/webauthn.errors.test.ts', 'test/recoveryCodes.test.ts',
    'test/GoTrueClient.lockWarning.test.ts', 'test/GoTrueClient.refreshRejection.test.ts']],
  ['packages/core/postgrest-js', ['jest', '--runInBand', '--coverage=false',
    'test/version-and-constants.test.ts', 'test/retry.test.ts', 'test/fetch-errors.test.ts',
    'test/headers-serialization.test.ts']],
]

for (const [dir, cmd] of SUITES) {
  console.log(`\n== test ${dir}`)
  execFileSync('npx', cmd, { cwd: path.join(root, dir), stdio: 'inherit' })
}
