import CorebaseClient from './CorebaseClient'
import type { CorebaseClientOptions } from './lib/types'

export * from '@corebase-so/auth-js'
export type { User as AuthUser, Session as AuthSession } from '@corebase-so/auth-js'
export type {
  PostgrestResponse,
  PostgrestSingleResponse,
  PostgrestMaybeSingleResponse,
  PostgrestOpenApiSpec,
  PostgrestQueryBuilderOptions,
  PostgrestBuilder,
  PostgrestFilterBuilder,
  PostgrestTransformBuilder,
  PostgrestQueryBuilder,
} from '@corebase-so/postgrest-js'
export { PostgrestError } from '@corebase-so/postgrest-js'
export { StorageApiError } from '@corebase-so/storage-js'
export * from '@corebase-so/realtime-js'
export { default as CorebaseClient } from './CorebaseClient'
// Corebase's own: moving a Postgres database into a project (src/migrate.ts).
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
} from './migrate'
export type {
  CorebaseClientOptions,
  TracePropagationOptions,
  QueryResult,
  QueryData,
  QueryError,
  DatabaseWithoutInternals,
} from './lib/types'

/**
 * Creates a new Corebase Client.
 *
 * @example Creating a Corebase client
 * ```ts
 * import { createClient } from '@corebase-so/corebase-js'
 *
 * const corebase = createClient('https://xyzcompany.corebase.so', 'your-publishable-key')
 * const { data, error } = await corebase.from('profiles').select('*')
 * ```
 */
export const createClient = <
  Database = any,
  SchemaNameOrClientOptions extends
    | (string & keyof Omit<Database, '__InternalCorebase'>)
    | { PostgrestVersion: string } = 'public' extends keyof Omit<Database, '__InternalCorebase'>
    ? 'public'
    : string & keyof Omit<Database, '__InternalCorebase'>,
  SchemaName extends string & keyof Omit<Database, '__InternalCorebase'> =
    SchemaNameOrClientOptions extends string & keyof Omit<Database, '__InternalCorebase'>
      ? SchemaNameOrClientOptions
      : 'public' extends keyof Omit<Database, '__InternalCorebase'>
        ? 'public'
        : string & keyof Omit<Omit<Database, '__InternalCorebase'>, '__InternalCorebase'>,
>(
  corebaseUrl: string,
  corebaseKey: string,
  options?: CorebaseClientOptions<SchemaName>
): CorebaseClient<Database, SchemaNameOrClientOptions, SchemaName> => {
  return new CorebaseClient<Database, SchemaNameOrClientOptions, SchemaName>(
    corebaseUrl,
    corebaseKey,
    options
  )
}

// Check for Node.js <= 20 deprecation
function shouldShowDeprecationWarning(): boolean {
  // Skip in browser and Deno environments
  if (typeof window !== 'undefined' || (globalThis as any)['Deno'] !== undefined) {
    return false
  }

  // Skip if process is not available (e.g., Edge Runtime)
  // Use dynamic property access to avoid Next.js Edge Runtime static analysis warnings
  const _process = (globalThis as any)['process']
  if (!_process) {
    return false
  }

  const processVersion = _process['version']
  if (processVersion === undefined || processVersion === null) {
    return false
  }

  const versionMatch = processVersion.match(/^v(\d+)\./)
  if (!versionMatch) {
    return false
  }

  const majorVersion = parseInt(versionMatch[1], 10)
  return majorVersion <= 20
}

if (shouldShowDeprecationWarning()) {
  console.warn(
    `⚠️  Node.js 20 and below are deprecated and will no longer be supported in future versions of @corebase-so/corebase-js. ` +
      `Please upgrade to Node.js 22 or later. ` +
      `For more information, visit: https://corebase.so/docs`
  )
}
