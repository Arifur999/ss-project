import { describe, expect, it } from 'vitest'
import { trialWelcomeDays } from './trialWelcome'

const NOW = new Date('2026-11-30T06:00:00.000Z')
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString()

const liveTrial = {
  plan_type: 'free_trial',
  plan_status: 'active',
  status: 'trial',
  start_date: NOW.toISOString(),
  expiry_date: inDays(14),
}

describe('trialWelcomeDays', () => {
  it('announces the full trial on the day it starts', () => {
    expect(trialWelcomeDays(liveTrial, NOW)).toBe(14)
  })

  it('counts what is left when the owner confirms their email a few days late', () => {
    expect(trialWelcomeDays({ ...liveTrial, start_date: inDays(-3), expiry_date: inDays(11) }, NOW)).toBe(11)
  })

  // The shape the old registration left behind: nothing started, so there is
  // nothing to congratulate anybody on.
  it('says nothing when the trial never started', () => {
    expect(trialWelcomeDays({ ...liveTrial, plan_status: 'expired', expiry_date: NOW.toISOString() }, NOW)).toBeNull()
  })

  it('says nothing once the trial has run out', () => {
    expect(trialWelcomeDays({ ...liveTrial, start_date: inDays(-20), expiry_date: inDays(-6) }, NOW)).toBeNull()
  })

  it('says nothing for a blocked or suspended account', () => {
    expect(trialWelcomeDays({ ...liveTrial, status: 'blocked' }, NOW)).toBeNull()
    expect(trialWelcomeDays({ ...liveTrial, plan_status: 'suspended' }, NOW)).toBeNull()
  })

  it('says nothing for a paid plan or a missing subscription', () => {
    expect(trialWelcomeDays({ ...liveTrial, plan_type: 'yearly' }, NOW)).toBeNull()
    expect(trialWelcomeDays(null, NOW)).toBeNull()
  })
})
