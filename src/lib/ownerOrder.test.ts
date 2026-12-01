import { describe, expect, it } from 'vitest'
import { orderOwners } from './ownerOrder'

const NOW = new Date(2026, 11, 1, 15, 0)
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString()

const rows = [
  { name: 'last week', joined: ago(24 * 7), expiry: inDays(7) },
  { name: 'ten minutes ago', joined: ago(0.2), expiry: inDays(14) },
  { name: 'no date', joined: null, expiry: inDays(3) },
  { name: 'yesterday', joined: ago(26), expiry: inDays(13) },
  { name: 'a month ago', joined: ago(24 * 30), expiry: inDays(-16) },
]
const dates = { joinedOf: (row: (typeof rows)[number]) => row.joined, expiryOf: (row: (typeof rows)[number]) => row.expiry }
const names = (list: typeof rows) => list.map(row => row.name)

describe('orderOwners', () => {
  // The reason for the default: a sign-up from ten minutes ago must be the
  // first row, not somewhere in the middle of the table.
  it('puts the newest registration first', () => {
    expect(names(orderOwners(rows, dates, 'newest', NOW))).toEqual(['ten minutes ago', 'yesterday', 'last week', 'a month ago', 'no date'])
  })

  it('puts the oldest first when asked, with undated rows still last', () => {
    expect(names(orderOwners(rows, dates, 'oldest', NOW))).toEqual(['a month ago', 'last week', 'yesterday', 'ten minutes ago', 'no date'])
  })

  it('orders by days left when asked', () => {
    expect(names(orderOwners(rows, dates, 'endingSoon', NOW))).toEqual(['no date', 'last week', 'yesterday', 'ten minutes ago', 'a month ago'])
    expect(names(orderOwners(rows, dates, 'mostDaysLeft', NOW))[0]).toBe('a month ago')
  })

  it('keeps rows registered at the same instant in the order they came in', () => {
    const same = [{ name: 'a', joined: ago(1), expiry: null }, { name: 'b', joined: ago(1), expiry: null }]
    const sameDates = { joinedOf: (row: (typeof same)[number]) => row.joined, expiryOf: (row: (typeof same)[number]) => row.expiry }
    expect(orderOwners(same, sameDates, 'newest', NOW).map(row => row.name)).toEqual(['a', 'b'])
  })

  it('does not change the list it was given', () => {
    const before = names(rows)
    orderOwners(rows, dates, 'newest', NOW)
    expect(names(rows)).toEqual(before)
  })
})
