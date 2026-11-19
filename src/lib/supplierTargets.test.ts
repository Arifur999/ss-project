import { describe, expect, it } from 'vitest'
import { coversMonthKey, monthKeyOf, monthlyTargetFor, monthsInPeriod, periodFromMonthly, targetLine, targetState } from './supplierTargets'

const target = (over: Record<string, unknown> = {}) => ({
  id: 't1',
  supplier_id: 'sup-a',
  start_year: 2026,
  start_month: 1,
  end_year: 2026,
  end_month: 12,
  total_amount: 4_800_000,
  commission_rule: 'percent',
  commission_value: 3,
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
    // Unreachable through the UI - the validation refuses a backwards range at
    // both edges - but dividing by zero months must not reach a screen.
    expect(monthsInPeriod(target({ start_month: 6, end_month: 1 }))).toBe(1)
  })
})

describe('coversMonthKey', () => {
  it('includes both ends', () => {
    const row = target({ start_month: 4, end_month: 9 })
    expect(coversMonthKey(row, '2026-04')).toBe(true)
    expect(coversMonthKey(row, '2026-09')).toBe(true)
  })

  it('excludes the months either side', () => {
    const row = target({ start_month: 4, end_month: 9 })
    expect(coversMonthKey(row, '2026-03')).toBe(false)
    expect(coversMonthKey(row, '2026-10')).toBe(false)
  })

  it('does not confuse a month number across years', () => {
    // The comparison is year*12+month, not the month alone.
    const row = target({ start_month: 4, end_month: 9 })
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

  it('keeps a percent rule as the per cent it is', () => {
    const monthly = monthlyTargetFor([target()], 'sup-a', '2026-05')
    expect(monthly?.rule).toBe('percent')
    expect(monthly?.value).toBe(3)
  })

  /**
   * The judgement call in this module.
   *
   * `total_amount` is the figure for the whole agreement and every screen
   * divides it per month. A fixed commission is read the same way, because the
   * two halves of one agreement should not be scaled differently - taken as a
   * per-month amount instead, a one-off 12,000 bonus on a year-long target
   * would quietly pay out 144,000.
   */
  it('divides a fixed commission across the period, as the target itself is', () => {
    const monthly = monthlyTargetFor([target({ commission_rule: 'fixed', commission_value: 12_000 })], 'sup-a', '2026-05')
    expect(monthly?.value).toBe(1_000)
    expect(targetLine(monthly!, 400_000).commission).toBe(1_000)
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

describe('targetLine', () => {
  const monthly = () => monthlyTargetFor([target()], 'sup-a', '2026-05')!

  it('says what is left while the target is unmet', () => {
    const at = targetLine(monthly(), 360_000)
    expect(at.met).toBe(false)
    expect(at.remaining).toBe(40_000)
    expect(at.percent).toBe(90)
    expect(at.commission).toBe(12_000)
  })

  it('meets the target exactly on the number', () => {
    const at = targetLine(monthly(), 400_000)
    expect(at.met).toBe(true)
    expect(at.remaining).toBe(0)
  })

  /**
   * The commission has to hold still while the buying grows, or the page could
   * not promise it before the target was reached.
   */
  it('does not move as the buying grows', () => {
    expect(targetLine(monthly(), 100_000).commission).toBe(12_000)
    expect(targetLine(monthly(), 900_000).commission).toBe(12_000)
  })

  it('clamps the bar at a hundred and never below zero', () => {
    expect(targetLine(monthly(), 800_000).percent).toBe(100)
    expect(targetLine(monthly(), -50_000).percent).toBe(0)
  })

  it('pays nothing when there is no rule', () => {
    const none = monthlyTargetFor([target({ commission_rule: 'none' })], 'sup-a', '2026-05')!
    expect(targetLine(none, 500_000).commission).toBe(0)
  })

  it('pays nothing on a target of zero, and is never met by one', () => {
    const blank = monthlyTargetFor([target({ total_amount: 0 })], 'sup-a', '2026-05')!
    const at = targetLine(blank, 90_000)
    expect(at.commission).toBe(0)
    expect(at.met).toBe(false)
    expect(at.percent).toBe(0)
    expect(at.remaining).toBe(0)
  })

  it('pays nothing on a rule worth nothing', () => {
    const zero = monthlyTargetFor([target({ commission_value: 0 })], 'sup-a', '2026-05')!
    expect(targetLine(zero, 500_000).commission).toBe(0)
  })
})

describe('periodFromMonthly', () => {
  const period = { start_year: 2026, start_month: 1, end_year: 2026, end_month: 12 }

  it('multiplies the monthly target up to the period total', () => {
    const row = periodFromMonthly({ monthly: 400_000, commission: 3, rule: 'percent', ...period })
    expect(row.months).toBe(12)
    expect(row.total_amount).toBe(4_800_000)
  })

  it('leaves a percent alone, because a rate does not scale with months', () => {
    const row = periodFromMonthly({ monthly: 400_000, commission: 3, rule: 'percent', ...period })
    expect(row.commission_value).toBe(3)
  })

  it('multiplies a fixed commission up, as the target itself is', () => {
    const row = periodFromMonthly({ monthly: 400_000, commission: 1_000, rule: 'fixed', ...period })
    expect(row.commission_value).toBe(12_000)
  })

  /**
   * The round trip is the whole point of having both functions.
   *
   * What the owner typed has to be what the page shows them next time. If
   * these two ever disagree, a target would quietly change value every time it
   * was saved and reopened.
   */
  it('reads back as the monthly figures that were typed', () => {
    for (const rule of ['percent', 'fixed'] as const) {
      const typed = { monthly: 400_000, commission: rule === 'percent' ? 3 : 1_000 }
      const stored = periodFromMonthly({ ...typed, rule, ...period })
      const back = monthlyTargetFor(
        [{ supplier_id: 'sup-a', ...period, total_amount: stored.total_amount, commission_rule: rule, commission_value: stored.commission_value }],
        'sup-a',
        '2026-07',
      )
      expect(back?.target).toBe(typed.monthly)
      expect(back?.value).toBe(typed.commission)
    }
  })

  it('treats a single month as one, not as none', () => {
    const row = periodFromMonthly({ monthly: 50_000, commission: 2_000, rule: 'fixed', start_year: 2026, start_month: 4, end_year: 2026, end_month: 4 })
    expect(row.total_amount).toBe(50_000)
    expect(row.commission_value).toBe(2_000)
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
