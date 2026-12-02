import { describe, expect, it } from 'vitest'
import { countViews, daysUntil, duplicateIds, inView, phoneKey, type ViewOwner } from './customerViews'

const NOW = new Date('2026-12-02T06:00:00Z')
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString()

const owner = (patch: Partial<ViewOwner>): ViewOwner => ({
  owner_id: 'o1',
  phone: '01711111111',
  planType: 'free_trial',
  effectiveStatus: 'active',
  expiryDate: inDays(10),
  lastActive: '2026-12-01T10:00:00Z',
  ...patch,
})
const none = { dups: new Set<string>(), churned: new Set<string>() }

describe('the views', () => {
  it('counts a live free trial as on trial, not paying', () => {
    const o = owner({})
    expect(inView(o, 'trial', none, NOW)).toBe(true)
    expect(inView(o, 'paying', none, NOW)).toBe(false)
  })

  it('counts a live monthly or yearly plan as paying', () => {
    expect(inView(owner({ planType: 'monthly' }), 'paying', none, NOW)).toBe(true)
    expect(inView(owner({ planType: 'yearly' }), 'paying', none, NOW)).toBe(true)
  })

  // An expired yearly plan is not paying, even though its plan says yearly.
  it('never counts an ended plan as paying or on trial', () => {
    const ended = owner({ planType: 'yearly', effectiveStatus: 'expired', expiryDate: inDays(-3) })
    expect(inView(ended, 'paying', none, NOW)).toBe(false)
    expect(inView(ended, 'expired', none, NOW)).toBe(true)
    expect(inView(owner({ effectiveStatus: 'expired' }), 'trial', none, NOW)).toBe(false)
  })

  it('puts a live account ending within 7 days in "ends in 7 days", today included', () => {
    expect(inView(owner({ expiryDate: inDays(7) }), 'ending', none, NOW)).toBe(true)
    expect(inView(owner({ expiryDate: inDays(0.2) }), 'ending', none, NOW)).toBe(true)
    expect(inView(owner({ expiryDate: inDays(8) }), 'ending', none, NOW)).toBe(false)
    expect(inView(owner({ expiryDate: inDays(3), effectiveStatus: 'expired' }), 'ending', none, NOW)).toBe(false)
  })

  it('finds owners who never opened the software', () => {
    expect(inView(owner({ lastActive: null }), 'never', none, NOW)).toBe(true)
    expect(inView(owner({}), 'never', none, NOW)).toBe(false)
  })

  it('puts blocked and suspended together', () => {
    expect(inView(owner({ effectiveStatus: 'blocked' }), 'blocked', none, NOW)).toBe(true)
    expect(inView(owner({ effectiveStatus: 'suspended' }), 'blocked', none, NOW)).toBe(true)
  })

  it('takes payment-pending and churned from what it is told', () => {
    expect(inView(owner({ effectiveStatus: 'pending' }), 'pending', none, NOW)).toBe(true)
    expect(inView(owner({}), 'churned', { dups: new Set(), churned: new Set(['o1']) }, NOW)).toBe(true)
  })
})

describe('duplicates', () => {
  it('reads one number however it was written', () => {
    expect(phoneKey('01712-345678')).toBe('01712345678')
    expect(phoneKey('+8801712345678')).toBe('01712345678')
    expect(phoneKey('')).toBe('')
    expect(phoneKey('-')).toBe('')
  })

  it('marks every account that shares a phone number, and only those', () => {
    const list = [
      owner({ owner_id: 'a', phone: '01915-338420' }),
      owner({ owner_id: 'b', phone: '+8801915338420' }),
      owner({ owner_id: 'c', phone: '01711111111' }),
      owner({ owner_id: 'd', phone: '-' }),
      owner({ owner_id: 'e', phone: '-' }),
    ]
    expect([...duplicateIds(list)].sort()).toEqual(['a', 'b'])
  })
})

describe('counting', () => {
  it('counts each view, an owner in several views counted in each', () => {
    const list = [
      owner({ owner_id: 'a' }),
      owner({ owner_id: 'b', planType: 'monthly', expiryDate: inDays(2) }),
      owner({ owner_id: 'c', effectiveStatus: 'expired', lastActive: null }),
    ]
    const counts = countViews(list, none, NOW)
    expect(counts.all).toBe(3)
    expect(counts.trial).toBe(1)
    expect(counts.paying).toBe(1)
    expect(counts.ending).toBe(1)
    expect(counts.expired).toBe(1)
    expect(counts.never).toBe(1)
  })

  it('has no days left without an expiry', () => {
    expect(daysUntil(null, NOW)).toBeNull()
  })
})
