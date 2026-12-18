import { getDefaultPropagationTargets } from '../src/defaults'
import { shouldPropagateToTarget } from '../src/validate'

describe('getDefaultPropagationTargets', () => {
  it('should include exact project hostname', () => {
    const targets = getDefaultPropagationTargets('https://myproject.corebase.so')

    expect(targets).toContain('myproject.corebase.so')
  })

  it('should include Corebase cloud wildcard targets', () => {
    const targets = getDefaultPropagationTargets('https://myproject.corebase.so')

    expect(targets).toContain('*.corebase.so')
    expect(targets).toContain('*.corebase.so')
  })

  it('should not use regex targets (avoids ReDoS surface)', () => {
    const targets = getDefaultPropagationTargets('https://myproject.corebase.so')
    expect(targets.some((t) => t instanceof RegExp)).toBe(false)
  })

  it('should include localhost and loopback addresses', () => {
    const targets = getDefaultPropagationTargets('https://myproject.corebase.so')

    expect(targets).toContain('localhost')
    expect(targets).toContain('127.0.0.1')
    expect(targets).toContain('[::1]')
  })

  it('should handle invalid URL gracefully', () => {
    const targets = getDefaultPropagationTargets('not-a-url')

    // Should still include cloud domains and localhost
    expect(targets.length).toBeGreaterThan(0)
    expect(targets).toContain('localhost')
    expect(targets).toContain('127.0.0.1')
    expect(targets).toContain('[::1]')
  })

  it('should handle URL with port', () => {
    const targets = getDefaultPropagationTargets('https://myproject.corebase.so:3000')

    expect(targets).toContain('myproject.corebase.so')
  })

  it('should handle URL with path', () => {
    const targets = getDefaultPropagationTargets('https://myproject.corebase.so/rest/v1')

    expect(targets).toContain('myproject.corebase.so')
  })

  it('should match corebase.so subdomains via wildcard', () => {
    const targets = getDefaultPropagationTargets('https://myproject.corebase.so')

    expect(shouldPropagateToTarget('https://myproject.corebase.so/x', targets)).toBe(true)
    expect(shouldPropagateToTarget('https://another.corebase.so/x', targets)).toBe(true)
    expect(shouldPropagateToTarget('https://evil.com/x', targets)).toBe(false)
  })

  it('should match corebase.so subdomains via wildcard', () => {
    const targets = getDefaultPropagationTargets('https://myproject.corebase.so')

    expect(shouldPropagateToTarget('https://myproject.corebase.so/x', targets)).toBe(true)
    expect(shouldPropagateToTarget('https://another.corebase.so/x', targets)).toBe(true)
    expect(shouldPropagateToTarget('https://evil.com/x', targets)).toBe(false)
  })
})
