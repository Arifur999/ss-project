import { afterEach, describe, expect, it, vi } from 'vitest'
import { trackCompleteRegistration, trackPixel } from './pixel'

const asGlobal = () => globalThis as unknown as { fbq?: unknown }

afterEach(() => { delete asGlobal().fbq })

describe('trackPixel', () => {
  it('sends the event when the pixel is loaded', () => {
    const fbq = vi.fn()
    asGlobal().fbq = fbq

    expect(trackPixel('Lead')).toBe(true)
    expect(fbq).toHaveBeenCalledWith('track', 'Lead', undefined)
  })

  it('passes parameters through', () => {
    const fbq = vi.fn()
    asGlobal().fbq = fbq

    trackPixel('Purchase', { value: 399, currency: 'BDT' })
    expect(fbq).toHaveBeenCalledWith('track', 'Purchase', { value: 399, currency: 'BDT' })
  })

  /**
   * The pixel is missing more often than one might expect - on localhost,
   * behind an ad blocker, and in the moment before the script arrives. None of
   * those may stop someone opening an account.
   */
  it('does nothing when the pixel never loaded', () => {
    expect(trackPixel('Lead')).toBe(false)
  })

  it('does nothing when fbq is there but is not callable', () => {
    // An ad blocker that stubs the global with an object rather than removing
    // it would otherwise throw on the call.
    asGlobal().fbq = { queue: [] }
    expect(trackPixel('Lead')).toBe(false)
  })

  it('swallows an exception from inside the pixel', () => {
    asGlobal().fbq = () => { throw new Error('blocked') }
    expect(() => trackPixel('Lead')).not.toThrow()
    expect(trackPixel('Lead')).toBe(false)
  })
})

describe('trackCompleteRegistration', () => {
  it('sends the event Meta optimises signups on', () => {
    const fbq = vi.fn()
    asGlobal().fbq = fbq

    expect(trackCompleteRegistration()).toBe(true)
    expect(fbq).toHaveBeenCalledWith('track', 'CompleteRegistration', undefined)
  })

  it('is silent when there is no pixel', () => {
    expect(trackCompleteRegistration()).toBe(false)
  })
})
