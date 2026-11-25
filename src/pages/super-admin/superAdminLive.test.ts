import { describe, expect, it } from 'vitest'
import { effectiveStatus, statusLabel } from './superAdminLive'

/**
 * The super admin's lists had their own copy of the rule that decides what an
 * owner is called, and it carried the same ordering mistake as the owner-side
 * copy: plan_status read before status. Fixing one and not the other is why
 * "expired" kept reappearing after each fix.
 *
 * These tests are about the lists an administrator looks at, which is where it
 * was last seen.
 */

const row = (over: Record<string, unknown> = {}) => ({
  status: 'expired',
  plan_status: 'expired',
  trial_end: '2026-12-01T00:00:00Z',
  active_until: null,
  expiry_date: '2026-11-20T08:00:00Z',
  ...over,
}) as Parameters<typeof effectiveStatus>[0]

describe('effectiveStatus for the super admin lists', () => {
  /**
   * The one the owner reported. Submitting a bKash payment writes status
   * "pending" and leaves plan_status "expired", so an owner waiting for this
   * very admin to approve their money was listed as expired.
   */
  it('lists an owner awaiting approval as pending, not expired', () => {
    expect(effectiveStatus(row({ status: 'pending' }))).toBe('pending')
  })

  it('lists an owner awaiting approval on a lapsed plan as pending too', () => {
    expect(effectiveStatus(row({
      status: 'pending',
      start_date: '2026-09-01T00:00:00Z',
      expiry_date: '2026-10-01T00:00:00Z',
    }))).toBe('pending')
  })

  /**
   * A fresh signup has never run a plan: registration writes start and expiry
   * at the same instant. Not expired - nothing ran.
   */
  it('lists a brand-new signup as unstarted, not expired', () => {
    expect(effectiveStatus(row({
      start_date: '2026-11-20T08:00:00Z',
      expiry_date: '2026-11-20T08:00:00Z',
    }))).toBe('unstarted')
  })

  /**
   * And not as pending either, which was the next thing it was called. Both
   * mean "not paying yet", but to the administrator reading this list they are
   * opposite instructions: pending means a payment is sitting in the Payments
   * page waiting to be approved, and for someone who never opened a plan there
   * is nothing there to find.
   */
  it('keeps a signup that never started apart from one awaiting approval', () => {
    const neverStarted = row({
      start_date: '2026-11-20T08:00:00Z',
      expiry_date: '2026-11-20T08:00:00Z',
    })
    const paidAndWaiting = row({
      status: 'pending',
      start_date: '2026-11-20T08:00:00Z',
      expiry_date: '2026-11-20T08:00:00Z',
    })

    expect(effectiveStatus(neverStarted)).not.toBe(effectiveStatus(paidAndWaiting))
    expect(statusLabel(effectiveStatus(neverStarted))).toBe('no plan yet')
    expect(statusLabel(effectiveStatus(paidAndWaiting))).toBe('payment pending')
  })

  /**
   * The badge never prints a raw state name. "unstarted" is not a word an
   * administrator uses, and a bare "pending" does not say pending what.
   */
  it('gives every state words a person would use', () => {
    const states = ['unstarted', 'pending', 'trial', 'active', 'expired', 'blocked', 'suspended'] as const
    for (const state of states) {
      expect(statusLabel(state)).toBeTruthy()
    }
    expect(statusLabel('unstarted')).not.toBe('unstarted')
  })

  it('lists a live plan as active', () => {
    expect(effectiveStatus(row({
      status: 'active',
      plan_status: 'active',
      start_date: '2026-11-01T00:00:00Z',
      expiry_date: '2099-01-01T00:00:00Z',
    }))).toBe('active')
  })

  /** A plan that really ran and really ended is still expired. */
  it('lists a lapsed plan as expired', () => {
    expect(effectiveStatus(row({
      status: 'expired',
      plan_status: 'expired',
      start_date: '2026-09-01T00:00:00Z',
      expiry_date: '2026-10-01T00:00:00Z',
    }))).toBe('expired')
  })

  it('lists a plan past its date as expired even while the column says active', () => {
    // The hourly sweep may not have run yet; the date is the truth.
    expect(effectiveStatus(row({
      status: 'active',
      plan_status: 'active',
      start_date: '2026-09-01T00:00:00Z',
      expiry_date: '2026-10-01T00:00:00Z',
    }))).toBe('expired')
  })

  describe('an administrator decision outranks the dates', () => {
    it('lists a blocked owner as blocked', () => {
      expect(effectiveStatus(row({ status: 'blocked' }))).toBe('blocked')
    })

    it('lists a suspended owner as suspended even mid-term', () => {
      expect(effectiveStatus(row({
        status: 'active',
        plan_status: 'suspended',
        expiry_date: '2099-01-01T00:00:00Z',
      }))).toBe('suspended')
    })
  })

  /**
   * Granting seven days from the dashboard writes plan_status active, status
   * active and an expiry a week out. The list has to show that straight away,
   * or the admin cannot tell their own click worked.
   */
  it('lists an owner as active right after a seven-day grant', () => {
    const inAWeek = new Date(Date.now() + 7 * 86_400_000).toISOString()
    expect(effectiveStatus(row({
      status: 'active',
      plan_status: 'active',
      start_date: new Date().toISOString(),
      expiry_date: inAWeek,
      active_until: inAWeek,
    }))).toBe('active')
  })
})
