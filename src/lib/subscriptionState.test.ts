import { describe, expect, it } from 'vitest'
import { daysLeft, effectiveStatus, hasRealExpiry, planState, shouldChoosePlan } from './subscriptionState'

const NOW = new Date('2026-11-22T10:00:00Z')
const at = (iso: string) => new Date(iso)

/** What registerOwner writes: both dates the moment of signing up. */
const freshSignup = {
  plan_status: 'expired',
  status: 'expired',
  start_date: at('2026-11-20T08:00:00Z'),
  expiry_date: at('2026-11-20T08:00:00Z'),
}

describe('planState', () => {
  /**
   * The bug this module exists for.
   *
   * An account is born with plan_status "expired" and the two dates equal,
   * because the trial does not start until the owner opens the free-trial
   * card. Every screen reading plan_status therefore called a brand-new
   * account expired - and because choosing a paid plan changes no status, the
   * "expired" an owner saw after clicking Monthly was the one that had been
   * there since they signed up.
   */
  it('calls a fresh signup not started, not expired', () => {
    expect(planState(freshSignup, NOW)).toBe('never_started')
  })

  it('still says not started after a paid plan was chosen but not paid for', () => {
    // Choosing writes pending_plan_type and nothing else, so the row is
    // unchanged from registration.
    expect(planState({ ...freshSignup }, NOW)).toBe('never_started')
  })

  it('calls a running plan active', () => {
    expect(planState({
      plan_status: 'active',
      start_date: at('2026-11-01T00:00:00Z'),
      expiry_date: at('2026-12-01T00:00:00Z'),
    }, NOW)).toBe('active')
  })

  /** A plan that really ran and really ended. */
  it('calls a lapsed plan expired', () => {
    expect(planState({
      plan_status: 'expired',
      start_date: at('2026-09-01T00:00:00Z'),
      expiry_date: at('2026-10-01T00:00:00Z'),
    }, NOW)).toBe('expired')
  })

  it('calls an active row whose date has passed expired', () => {
    // The hourly sweep has not run yet; the date is the truth, not the column.
    expect(planState({
      plan_status: 'active',
      start_date: at('2026-09-01T00:00:00Z'),
      expiry_date: at('2026-10-01T00:00:00Z'),
    }, NOW)).toBe('expired')
  })

  it('treats the moment of expiry as expired, not active', () => {
    expect(planState({
      plan_status: 'active',
      start_date: at('2026-11-01T00:00:00Z'),
      expiry_date: NOW,
    }, NOW)).toBe('expired')
  })

  describe('suspension outranks the dates', () => {
    it('reports a suspended plan as suspended even mid-term', () => {
      expect(planState({
        plan_status: 'suspended',
        start_date: at('2026-11-01T00:00:00Z'),
        expiry_date: at('2026-12-01T00:00:00Z'),
      }, NOW)).toBe('suspended')
    })

    it('reports a blocked signup as suspended, not as never started', () => {
      // Being blocked is the operative fact however the dates happen to sit.
      expect(planState({ ...freshSignup, status: 'blocked' }, NOW)).toBe('suspended')
    })
  })

  it('treats a missing subscription as never started', () => {
    expect(planState(null, NOW)).toBe('never_started')
    expect(planState(undefined, NOW)).toBe('never_started')
  })

  it('treats unreadable dates as never started rather than guessing', () => {
    expect(planState({ plan_status: 'expired', start_date: 'rubbish', expiry_date: 'rubbish' }, NOW)).toBe('never_started')
  })
})

describe('daysLeft', () => {
  /**
   * Null, not a negative number. "-2 days" is an answer to a question nobody
   * asked, and printing it is how an account came to look expired on the day
   * it was opened.
   */
  it('has no answer for a plan that never started', () => {
    expect(daysLeft(freshSignup, NOW)).toBe(null)
  })

  it('counts the days left on a running plan', () => {
    expect(daysLeft({
      plan_status: 'active',
      start_date: at('2026-11-01T00:00:00Z'),
      expiry_date: at('2026-11-25T10:00:00Z'),
    }, NOW)).toBe(3)
  })

  it('goes negative on a plan that really lapsed', () => {
    expect(daysLeft({
      plan_status: 'expired',
      start_date: at('2026-09-01T00:00:00Z'),
      expiry_date: at('2026-11-20T10:00:00Z'),
    }, NOW)).toBe(-2)
  })
})

describe('hasRealExpiry', () => {
  it('is false for a fresh signup, so no date is put on screen', () => {
    expect(hasRealExpiry(freshSignup, NOW)).toBe(false)
  })

  it('is true once a plan has actually run', () => {
    expect(hasRealExpiry({
      plan_status: 'expired',
      start_date: at('2026-09-01T00:00:00Z'),
      expiry_date: at('2026-10-01T00:00:00Z'),
    }, NOW)).toBe(true)
  })
})

describe('effectiveStatus', () => {
  /**
   * The bug the owner reported again and again, and the reason this function
   * moved into a tested module.
   *
   * Submitting a bKash payment writes status "pending" and LEAVES plan_status
   * "expired", because there is no access until a super admin approves. The
   * old check read plan_status first, so "Waiting for admin approval" could
   * never be reached: an owner who had just paid was told their subscription
   * had expired.
   */
  it('reports a submitted payment as pending, not expired', () => {
    expect(effectiveStatus({
      status: 'pending',
      plan_status: 'expired',
      start_date: at('2026-11-20T08:00:00Z'),
      expiry_date: at('2026-11-20T08:00:00Z'),
    }, NOW)).toBe('pending')
  })

  it('still reports pending when a lapsed plan is being renewed', () => {
    // Same ordering question with real dates behind it.
    expect(effectiveStatus({
      status: 'pending',
      plan_status: 'expired',
      start_date: at('2026-09-01T00:00:00Z'),
      expiry_date: at('2026-10-01T00:00:00Z'),
    }, NOW)).toBe('pending')
  })

  /** Registered, nothing chosen, nothing paid. Not expired - not begun. */
  it('reports a fresh signup as unstarted', () => {
    expect(effectiveStatus(freshSignup, NOW)).toBe('unstarted')
  })

  it('still reports unstarted after a paid plan was chosen but not paid for', () => {
    // choosePlan writes pending_plan_type only, so the row is as registered.
    expect(effectiveStatus({ ...freshSignup }, NOW)).toBe('unstarted')
  })

  it('reports a live plan as active', () => {
    expect(effectiveStatus({
      status: 'active',
      plan_status: 'active',
      start_date: at('2026-11-01T00:00:00Z'),
      expiry_date: at('2026-12-01T00:00:00Z'),
    }, NOW)).toBe('active')
  })

  it('reports a plan that really ended as expired', () => {
    expect(effectiveStatus({
      status: 'expired',
      plan_status: 'expired',
      start_date: at('2026-09-01T00:00:00Z'),
      expiry_date: at('2026-10-01T00:00:00Z'),
    }, NOW)).toBe('expired')
  })

  describe('an administrator decision outranks everything', () => {
    it('reports blocked even with a payment waiting', () => {
      expect(effectiveStatus({ ...freshSignup, status: 'blocked' }, NOW)).toBe('blocked')
    })

    it('reports suspended even mid-term', () => {
      expect(effectiveStatus({
        status: 'active',
        plan_status: 'suspended',
        start_date: at('2026-11-01T00:00:00Z'),
        expiry_date: at('2026-12-01T00:00:00Z'),
      }, NOW)).toBe('suspended')
    })
  })

  it('reports no subscription row as none', () => {
    expect(effectiveStatus(null, NOW)).toBe('none')
  })
})

describe('shouldChoosePlan', () => {
  /**
   * Both of these are fixed on the plan page, so both go there. A lock screen
   * would be a dead end with nothing to press.
   */
  it('sends an unstarted or expired owner to pick a plan', () => {
    expect(shouldChoosePlan('unstarted')).toBe(true)
    expect(shouldChoosePlan('expired')).toBe(true)
  })

  it('leaves everyone else where they are', () => {
    // Pending especially: they have already paid and there is nothing to
    // choose - sending them back to the plans would invite a second payment.
    expect(shouldChoosePlan('pending')).toBe(false)
    expect(shouldChoosePlan('active')).toBe(false)
    expect(shouldChoosePlan('blocked')).toBe(false)
    expect(shouldChoosePlan('suspended')).toBe(false)
  })
})
