import { describe, expect, it } from 'vitest'
import {
  coversMonthKey,
  monthKeyOf,
  monthlyTargetFor,
  monthsCovered,
  monthsInPeriod,
  periodFromMonthly,
  targetLine,
  targetState,
} from './supplierTargets'

const target = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  supplier_id: 'sup-a',
  start_year: 2026,
  start_month: 1,
  end_year: 2026,
  end_month: 12,
  total_amount: 4_800_000,
  ...over,
})

describe('monthKeyOf', () => {
  it('writes the month the way the stored dates are written', () => {
    expect(monthKeyOf(new Date(2026, 10, 19))).toBe('2026-11')
  })

  it('pads a single-digit month', () => {
    expect(monthKeyOf(new Date(2026, 2, 1))).toBe('2026-03')
  })

  /**
   * Why this is not built from toISOString.
   *
   * That converts to UTC first, and in Bangladesh (+06) the first six hours of
   * every first of the month fall in the month before once converted - so a
   * target would read as unmet on the morning it opened.
   */
  it('does not slide into the month before at the turn of one', () => {
    expect(monthKeyOf(new Date(2026, 10, 1, 3, 0, 0))).toBe('2026-11')
  })
})

describe('monthsInPeriod', () => {
  it('counts both ends', () => {
    expect(monthsInPeriod(target())).toBe(12)
    expect(monthsInPeriod(target({ start_month: 3, end_month: 3 }))).toBe(1)
  })

  it('counts across a year boundary', () => {
    expect(monthsInPeriod(target({ start_year: 2026, start_month: 11, end_year: 2027, end_month: 2 }))).toBe(4)
  })

  it('never returns less than one', () => {
    // Dividing by zero months must not reach a screen.
    expect(monthsInPeriod(target({ start_month: 6, end_month: 1 }))).toBe(1)
  })
})

describe('coversMonthKey', () => {
  const row = target({ start_month: 4, end_month: 9 })

  it('includes both ends', () => {
    expect(coversMonthKey(row, '2026-04')).toBe(true)
    expect(coversMonthKey(row, '2026-09')).toBe(true)
  })

  it('excludes the months either side', () => {
    expect(coversMonthKey(row, '2026-03')).toBe(false)
    expect(coversMonthKey(row, '2026-10')).toBe(false)
  })

  it('does not confuse a month number across years', () => {
    expect(coversMonthKey(row, '2025-06')).toBe(false)
    expect(coversMonthKey(row, '2027-06')).toBe(false)
  })

  it('refuses a month key it cannot read', () => {
    expect(coversMonthKey(target(), '')).toBe(false)
  })
})

describe('monthlyTargetFor', () => {
  it('divides the period total into the month', () => {
    const monthly = monthlyTargetFor([target()], 'sup-a', '2026-05')
    expect(monthly?.target).toBe(400_000)
    expect(monthly?.months).toBe(12)
  })

  it('has nothing for a supplier with no target in that month', () => {
    expect(monthlyTargetFor([target()], 'sup-a', '2027-01')).toBe(null)
    expect(monthlyTargetFor([target()], 'sup-b', '2026-05')).toBe(null)
  })

  it('prefers the agreement made later where two overlap', () => {
    // Otherwise the answer would depend on what order the API returned them in.
    const old = target({ id: 'old', start_month: 1, end_month: 12, total_amount: 1_200_000 })
    const recent = target({ id: 'new', start_month: 6, end_month: 12, total_amount: 700_000 })
    const monthly = monthlyTargetFor([old, recent], 'sup-a', '2026-07')
    expect(monthly?.row.id).toBe('new')
    expect(monthly?.target).toBe(100_000)
  })
})

describe('periodFromMonthly', () => {
  it('sets one month at the amount given', () => {
    const row = periodFromMonthly({ mode: 'one', year: 2026, month: 4, amount: 300_000 })
    expect(row).toMatchObject({
      start_year: 2026, start_month: 4, end_year: 2026, end_month: 4,
      total_amount: 300_000, months: 1,
    })
  })

  it('spreads a whole-year figure over its twelve months', () => {
    const row = periodFromMonthly({ mode: 'year', year: 2026, amount: 4_800_000 })
    expect(row).toMatchObject({ start_month: 1, end_month: 12, total_amount: 4_800_000, months: 12 })
  })

  it('shares one total across the months of a range', () => {
    const row = periodFromMonthly({ mode: 'range', year: 2026, from: '2026-04', to: '2026-09', amount: 1_200_000 })
    expect(row.months).toBe(6)
    expect(row.total_amount).toBe(1_200_000)
  })

  it('carries a range across a year boundary', () => {
    const row = periodFromMonthly({ mode: 'range', year: 2026, from: '2026-11', to: '2027-02', amount: 400_000 })
    expect(row).toMatchObject({
      start_year: 2026, start_month: 11, end_year: 2027, end_month: 2,
      months: 4, total_amount: 400_000,
    })
  })

  /**
   * Two months picked in the wrong order is not information worth refusing.
   *
   * The owner said which two months they meant; the order they clicked them in
   * says nothing, so they are swapped rather than rejected.
   */
  it('swaps a backwards range instead of refusing it', () => {
    const row = periodFromMonthly({ mode: 'range', year: 2026, from: '2026-09', to: '2026-04', amount: 1_200_000 })
    expect(row).toMatchObject({ start_month: 4, end_month: 9, months: 6, total_amount: 1_200_000 })
  })

  /**
   * The round trip is the point of having both functions: what the owner typed
   * has to be what the page shows them next time, or a target would quietly
   * change value every time it was saved and reopened.
   */
  it('reads back as the monthly figure that was typed', () => {
    const one = periodFromMonthly({ mode: 'one', year: 2026, month: 7, amount: 250_000 })
    const range = periodFromMonthly({ mode: 'range', year: 2026, from: '2026-03', to: '2026-08', amount: 1_500_000 })
    const year = periodFromMonthly({ mode: 'year', year: 2026, amount: 3_000_000 })

    const readBack = (figures: ReturnType<typeof periodFromMonthly>) =>
      monthlyTargetFor([{ supplier_id: 'sup-a', ...figures }], 'sup-a', monthsCovered(figures)[0])?.target

    expect(readBack(one)).toBe(250_000)
    expect(readBack(range)).toBe(250_000)
    expect(readBack(year)).toBe(250_000)
  })
})

describe('monthsCovered', () => {
  it('lists every month in order', () => {
    const figures = periodFromMonthly({ mode: 'range', year: 2026, from: '2026-04', to: '2026-07', amount: 1 })
    expect(monthsCovered(figures)).toEqual(['2026-04', '2026-05', '2026-06', '2026-07'])
  })

  it('rolls into the next year without producing a month thirteen', () => {
    const figures = periodFromMonthly({ mode: 'range', year: 2026, from: '2026-11', to: '2027-02', amount: 1 })
    expect(monthsCovered(figures)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
  })

  it('gives a single month for a one-month target', () => {
    expect(monthsCovered(periodFromMonthly({ mode: 'one', year: 2026, month: 12, amount: 1 }))).toEqual(['2026-12'])
  })

  it('gives twelve for a year, January first', () => {
    const all = monthsCovered(periodFromMonthly({ mode: 'year', year: 2026, amount: 1 }))
    expect(all).toHaveLength(12)
    expect(all[0]).toBe('2026-01')
    expect(all[11]).toBe('2026-12')
  })
})

describe('targetState', () => {
  const row = target({ start_year: 2026, start_month: 4, end_year: 2026, end_month: 9 })

  it('is running inside the period, both ends included', () => {
    expect(targetState(row, '2026-04')).toBe('running')
    expect(targetState(row, '2026-06')).toBe('running')
    expect(targetState(row, '2026-09')).toBe('running')
  })

  it('is upcoming before it starts', () => {
    expect(targetState(row, '2026-03')).toBe('upcoming')
    expect(targetState(row, '2025-12')).toBe('upcoming')
  })

  it('is finished after it ends', () => {
    expect(targetState(row, '2026-10')).toBe('finished')
    expect(targetState(row, '2027-01')).toBe('finished')
  })
})

describe('targetLine', () => {
  const monthly = () => monthlyTargetFor([target()], 'sup-a', '2026-05')!

  /**
   * What counts toward a target is money paid plus commission received, not the
   * value of what was ordered - the design says so in both languages and with a
   * worked example. The caller adds those two up, so what is pinned here is
   * that this function uses the figure it is handed and calls it `achieved`.
   */
  it('says what is left while the target is unmet', () => {
    const at = targetLine(monthly(), 360_000)
    expect(at.achieved).toBe(360_000)
    expect(at.met).toBe(false)
    expect(at.remaining).toBe(40_000)
    expect(at.percent).toBe(90)
  })

  it('meets the target exactly on the number', () => {
    const at = targetLine(monthly(), 400_000)
    expect(at.met).toBe(true)
    expect(at.remaining).toBe(0)
  })

  it('leaves nothing remaining once past it', () => {
    expect(targetLine(monthly(), 450_000).remaining).toBe(0)
  })

  it('clamps the bar at a hundred and never below zero', () => {
    expect(targetLine(monthly(), 800_000).percent).toBe(100)
    expect(targetLine(monthly(), -50_000).percent).toBe(0)
  })

  it('is never met by a target of zero', () => {
    // A goal nobody has to reach is not an agreement, and calling 0 of 0 "met"
    // would show a year of reached targets nobody ever set.
    const blank = monthlyTargetFor([target({ total_amount: 0 })], 'sup-a', '2026-05')!
    const at = targetLine(blank, 90_000)
    expect(at.met).toBe(false)
    expect(at.percent).toBe(0)
    expect(at.remaining).toBe(0)
  })
})
