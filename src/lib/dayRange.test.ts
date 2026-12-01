import { describe, expect, it } from 'vitest'
import { countByDayRange, dayRangeBounds, friendlyWhen, inDayRange } from './dayRange'

// Built from local-time parts, as the filter itself works: "today" is the
// viewer's calendar day wherever the test happens to run.
const at = (year: number, month: number, day: number, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute)
const NOW = at(2026, 12, 1, 15, 30)

describe('inDayRange', () => {
  it('keeps everything under all time, dated or not', () => {
    expect(inDayRange(at(2020, 1, 1), 'all', NOW)).toBe(true)
    expect(inDayRange(null, 'all', NOW)).toBe(true)
  })

  it('today is the whole calendar day, from midnight', () => {
    expect(inDayRange(at(2026, 12, 1, 0, 0), 'today', NOW)).toBe(true)
    expect(inDayRange(at(2026, 12, 1, 23, 59), 'today', NOW)).toBe(true)
    expect(inDayRange(at(2026, 11, 30, 23, 59), 'today', NOW)).toBe(false)
  })

  // A rolling 24 hours would call yesterday evening "today".
  it('yesterday evening is yesterday, not today', () => {
    const lastNight = at(2026, 11, 30, 22, 40)
    expect(inDayRange(lastNight, 'today', NOW)).toBe(false)
    expect(inDayRange(lastNight, 'yesterday', NOW)).toBe(true)
  })

  it('yesterday stops at midnight on both sides', () => {
    expect(inDayRange(at(2026, 11, 30, 0, 0), 'yesterday', NOW)).toBe(true)
    expect(inDayRange(at(2026, 11, 29, 23, 59), 'yesterday', NOW)).toBe(false)
    expect(inDayRange(at(2026, 12, 1, 0, 0), 'yesterday', NOW)).toBe(false)
  })

  it('the last 7 days are today and the six before it', () => {
    expect(inDayRange(at(2026, 11, 25, 0, 0), 'last7', NOW)).toBe(true)
    expect(inDayRange(at(2026, 11, 24, 23, 59), 'last7', NOW)).toBe(false)
    expect(inDayRange(at(2026, 12, 1, 9, 0), 'last7', NOW)).toBe(true)
  })

  it('this month starts on the 1st', () => {
    expect(inDayRange(at(2026, 12, 1, 0, 0), 'month', NOW)).toBe(true)
    expect(inDayRange(at(2026, 11, 30, 23, 59), 'month', NOW)).toBe(false)
  })

  it('leaves a row with no readable date out of every dated range', () => {
    for (const range of ['today', 'yesterday', 'last7', 'month'] as const) {
      expect(inDayRange(null, range, NOW)).toBe(false)
      expect(inDayRange('', range, NOW)).toBe(false)
      expect(inDayRange('not a date', range, NOW)).toBe(false)
    }
  })

  it('reads a date string as well as a Date', () => {
    expect(inDayRange(at(2026, 12, 1, 10, 0).toISOString(), 'today', NOW)).toBe(true)
  })
})

describe('dayRangeBounds', () => {
  it('crosses a month boundary for yesterday', () => {
    const bounds = dayRangeBounds('yesterday', at(2026, 12, 1, 8, 0))
    expect(bounds?.from.getDate()).toBe(30)
    expect(bounds?.from.getMonth()).toBe(10)
  })

  it('has no bounds for all time', () => {
    expect(dayRangeBounds('all', NOW)).toBeNull()
  })
})

describe('countByDayRange', () => {
  const rows = [
    { at: new Date(2026, 11, 1, 9, 0) },
    { at: new Date(2026, 11, 1, 14, 0) },
    { at: new Date(2026, 10, 30, 22, 40) },
    { at: new Date(2026, 10, 27, 10, 0) },
    { at: new Date(2026, 9, 3, 10, 0) },
    { at: null },
  ]
  const now = new Date(2026, 11, 1, 15, 30)

  it('counts every range at once', () => {
    expect(countByDayRange(rows, row => row.at, now)).toEqual({ all: 6, today: 2, yesterday: 1, last7: 4, month: 2 })
  })

  it('counts an empty list as all zeros', () => {
    expect(countByDayRange([], () => null, now)).toEqual({ all: 0, today: 0, yesterday: 0, last7: 0, month: 0 })
  })
})

describe('friendlyWhen', () => {
  const now = new Date(2026, 11, 1, 15, 30)

  it('says today and yesterday in words, with the time', () => {
    expect(friendlyWhen(new Date(2026, 11, 1, 9, 5), now)).toBe('Today, 9:05 AM')
    expect(friendlyWhen(new Date(2026, 10, 30, 22, 42), now)).toBe('Yesterday, 10:42 PM')
  })

  it('falls back to the date for anything older', () => {
    expect(friendlyWhen(new Date(2026, 10, 24, 10, 0), now)).toBe('24 Nov 2026')
  })

  it('is empty without a readable date', () => {
    expect(friendlyWhen(null, now)).toBe('')
    expect(friendlyWhen('nonsense', now)).toBe('')
  })
})
