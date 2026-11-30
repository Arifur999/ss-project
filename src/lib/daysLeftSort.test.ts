import { describe, expect, it } from 'vitest'
import { compareDaysLeft, sortByDaysLeft, wholeDaysLeft } from './daysLeftSort'

const NOW = new Date('2026-11-30T06:00:00.000Z')
const inDays = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString()

describe('wholeDaysLeft', () => {
  it('counts whole days to a date, negative once it has passed', () => {
    expect(wholeDaysLeft(inDays(3), NOW)).toBe(3)
    expect(wholeDaysLeft(inDays(-2), NOW)).toBe(-2)
  })

  it('has no answer without a readable date', () => {
    expect(wholeDaysLeft(null, NOW)).toBeNull()
    expect(wholeDaysLeft('', NOW)).toBeNull()
    expect(wholeDaysLeft('not a date', NOW)).toBeNull()
  })
})

describe('sortByDaysLeft', () => {
  const rows = [
    { name: 'nine left', expiry: inDays(9) },
    { name: 'ended a month ago', expiry: inDays(-30) },
    { name: 'ends tomorrow', expiry: inDays(1) },
    { name: 'no date', expiry: null },
    { name: 'ended yesterday', expiry: inDays(-1) },
    { name: 'three left', expiry: inDays(3) },
  ]
  const names = (list: typeof rows) => list.map(row => row.name)

  // The point of the ordering: the trial ending tomorrow is the one to call,
  // and a plain ascending sort would bury it under every long-dead account.
  it('puts the account soonest to end on top, not the one that ended longest ago', () => {
    expect(names(sortByDaysLeft(rows, row => row.expiry, 'asc', NOW))).toEqual([
      'ends tomorrow', 'three left', 'nine left', 'ended yesterday', 'ended a month ago', 'no date',
    ])
  })

  it('is the other way round when reversed', () => {
    expect(names(sortByDaysLeft(rows, row => row.expiry, 'desc', NOW))).toEqual([
      'no date', 'ended a month ago', 'ended yesterday', 'nine left', 'three left', 'ends tomorrow',
    ])
  })

  it('keeps rows that tie in the order they came in', () => {
    const tied = [{ name: 'a', expiry: inDays(5) }, { name: 'b', expiry: inDays(5) }, { name: 'c', expiry: inDays(5) }]
    expect(names(sortByDaysLeft(tied, row => row.expiry, 'asc', NOW))).toEqual(['a', 'b', 'c'])
  })

  it('does not change the list it was given', () => {
    const before = names(rows)
    sortByDaysLeft(rows, row => row.expiry, 'asc', NOW)
    expect(names(rows)).toEqual(before)
  })
})

describe('compareDaysLeft', () => {
  it('ranks today (0 days) as still running', () => {
    expect(compareDaysLeft(0, -1)).toBeLessThan(0)
    expect(compareDaysLeft(0, 1)).toBeLessThan(0)
  })
})
