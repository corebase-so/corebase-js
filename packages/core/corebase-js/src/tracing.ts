/**
 * Opt-in OpenTelemetry runtime for `tracePropagation`.
 *
 * Importing this module registers the OpenTelemetry trace context extractor
 * used by every Corebase client in the process. It has no exports — the
 * import itself is the opt-in:
 *
 * ```ts
 * import '@corebase-so/corebase-js/tracing'
 * import { createClient } from '@corebase-so/corebase-js'
 *
 * const corebase = createClient(url, key, { tracePropagation: true })
 * ```
 *
 * Requires `@opentelemetry/api` to be installed — this module imports it
 * directly, so bundlers include it and resolution fails loudly when it is
 * missing. Without this import, enabling `tracePropagation` logs a one-time
 * warning and requests are sent without trace headers.
 *
 * @module tracing
 */
import { propagation, context } from '@opentelemetry/api'
import { createTraceContextExtractor } from '@corebase-so/tracing'
import { registerTraceContextExtractor } from './lib/tracingRegistry'

registerTraceContextExtractor(createTraceContextExtractor({ propagation, context }))
