import type { TracePropagationTarget } from './types'

/**
 * Generate default propagation targets based on the Corebase project URL.
 *
 * By default, trace context is only propagated to Corebase domains for
 * security. This prevents leaking trace context to potentially malicious
 * third-party services.
 *
 * Wildcard strings (e.g. `*.corebase.so`) are matched with linear string
 * operations rather than regex, avoiding ReDoS risk.
 *
 * @param corebaseUrl - The Corebase project URL
 * @returns Array of default propagation targets
 */
export function getDefaultPropagationTargets(corebaseUrl: string): TracePropagationTarget[] {
  const targets: TracePropagationTarget[] = []

  // Add exact project hostname
  try {
    const url = new URL(corebaseUrl)
    targets.push(url.hostname)
  } catch (error) {
    // Invalid URL, skip exact hostname
  }

  // Corebase cloud domains. Use wildcard strings (not regex) — these are
  // matched by linear hostname-suffix checks, so there is no ReDoS surface.
  targets.push('*.corebase.so')

  // Localhost and loopback addresses for local development.
  targets.push('localhost', '127.0.0.1', '[::1]')

  return targets
}
