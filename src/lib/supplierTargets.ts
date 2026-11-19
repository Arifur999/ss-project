import { roundTaka } from './utils'

// ---------------------------------------------------------------------------
// Reading a stored purchase target back as "this month's goal", and writing
// one back from the three ways the owner is offered to set it.
//
// A target row holds one figure for a run of months. Every screen that shows
// it turns that back into a per-month goal by dividing by the month count
// rather than storing the monthly figure, which is what the purchase-target
// report has always done - a stored copy could only ever end up disagreeing
// with the period after an edit.
//
// What counts TOWARD a target is money paid to the supplier plus commission
// they gave back, not the value of what was ordered. The design says so in
// both languages and with a worked example: order five lakh, pay ten, and ten
// lakh counts. `TargetLine.achieved` is named for that.
// ---------------------------------------------------------------------------

export interface TargetRow {
  id?: string
  supplier_id?: unknown
  start_year?: unknown
  start_month?: unknown
  end_year?: unknown
  end_month?: unknown
  total_amount?: unknown
  created_at?: unknown
}

/**
 * This month as the stored dates are written: "2026-11".
 *
 * Built from the local date parts, not from toISOString - that converts to UTC
 * first, which in Bangladesh (+06) moves the first six hours of every first of
 * the month back into the month before.
 */
export function monthKeyOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

const periodIndex = (year: unknown, month: unknown) => Number(year || 0) * 12 + Number(month || 0)

/**
 * How many months a target covers, both ends included.
 *
 * At least 1: a period that ends before it starts is a typo rather than a
 * request for a negative number of months, and the validation refuses one at
 * both edges anyway.
 */
export function monthsInPeriod(row: TargetRow): number {
  return Math.max(1, periodIndex(row.end_year, row.end_month) - periodIndex(row.start_year, row.start_month) + 1)
}

/** Whether a target's period covers a "YYYY-MM" month. */
export function coversMonthKey(row: TargetRow, monthKey: string): boolean {
  const year = Number(monthKey.slice(0, 4))
  const month = Number(monthKey.slice(5, 7))
  if (!year || !month) return false
  const at = year * 12 + month
  return at >= periodIndex(row.start_year, row.start_month) && at <= periodIndex(row.end_year, row.end_month)
}

export interface MonthlyTarget {
  row: TargetRow
  /** The month's share of the period's total. */
  target: number
  months: number
}

/**
 * This month's goal for one supplier, or null if they have none.
 *
 * Where two targets overlap the month, the one that started latest wins: an
 * agreement made more recently is the one in force, and the alternative - the
 * first row found - would depend on what order the API happened to return.
 */
export function monthlyTargetFor(
  targets: TargetRow[],
  supplierId: string,
  monthKey: string,
): MonthlyTarget | null {
  const mine = targets
    .filter(row => String(row.supplier_id || '') === String(supplierId) && coversMonthKey(row, monthKey))
    .sort((left, right) =>
      periodIndex(right.start_year, right.start_month) - periodIndex(left.start_year, left.start_month) ||
      String(right.created_at || '').localeCompare(String(left.created_at || ''))
    )

  const row = mine[0]
  if (!row) return null

  const months = monthsInPeriod(row)
  return { row, target: roundTaka(roundTaka(row.total_amount) / months), months }
}

export type TargetMode = 'one' | 'range' | 'year'

export interface PeriodFigures {
  start_year: number
  start_month: number
  end_year: number
  end_month: number
  total_amount: number
  months: number
}

/**
 * The three ways the owner can set a target, as the one row the table stores.
 *
 * - `one`   a single month, at that amount
 * - `range` every month from one to another, sharing one total
 * - `year`  a figure for the whole year, spread evenly over its twelve months
 *
 * Only `one` names a per-month figure; the other two name a total that the
 * months share, which is how the agreement is usually struck - "twelve lakh
 * between March and August" rather than two lakh a month six times.
 *
 * All three end as a start month, an end month and a total, so the stored shape
 * never has to know which route it came by. `monthlyTargetFor` divides it back,
 * and a test holds the round trip - what the owner typed is what they see when
 * they open it again.
 *
 * A backwards range is read as the owner having picked the two months in the
 * wrong order and swapped, rather than refused: they said which two months they
 * meant, and the order they clicked them in is not information.
 */
export function periodFromMonthly(input: {
  mode: TargetMode
  year: number
  /** For `one`: which month. */
  month?: number
  /** For `range`: "YYYY-MM" at each end. */
  from?: string
  to?: string
  /** Per month for `one`; the whole period's total for `range` and `year`. */
  amount: number
}): PeriodFigures {
  const amount = roundTaka(input.amount)

  if (input.mode === 'one') {
    const month = Number(input.month) || 1
    return {
      start_year: input.year, start_month: month,
      end_year: input.year, end_month: month,
      total_amount: amount, months: 1,
    }
  }

  if (input.mode === 'year') {
    return {
      start_year: input.year, start_month: 1,
      end_year: input.year, end_month: 12,
      total_amount: amount, months: 12,
    }
  }

  const read = (value: unknown, fallbackYear: number, fallbackMonth: number) => {
    const text = String(value || '')
    const year = Number(text.slice(0, 4)) || fallbackYear
    const month = Number(text.slice(5, 7)) || fallbackMonth
    return { year, month }
  }
  let start = read(input.from, input.year, 1)
  let end = read(input.to, input.year, 12)
  if (end.year * 12 + end.month < start.year * 12 + start.month) {
    const swap = start; start = end; end = swap
  }

  const months = Math.max(1, end.year * 12 + end.month - (start.year * 12 + start.month) + 1)
  return {
    start_year: start.year, start_month: start.month,
    end_year: end.year, end_month: end.month,
    total_amount: amount, months,
  }
}

/** Every "YYYY-MM" a set of period figures covers, in order. */
export function monthsCovered(figures: PeriodFigures): string[] {
  const out: string[] = []
  const from = figures.start_year * 12 + figures.start_month
  for (let at = from; at < from + figures.months; at++) {
    const year = Math.floor((at - 1) / 12)
    const month = at - year * 12
    out.push(`${year}-${String(month).padStart(2, '0')}`)
  }
  return out
}

export type TargetState = 'running' | 'upcoming' | 'finished'

/** Where a target sits relative to the month being looked at. */
export function targetState(row: TargetRow, monthKey: string): TargetState {
  const at = Number(monthKey.slice(0, 4)) * 12 + Number(monthKey.slice(5, 7))
  if (at < periodIndex(row.start_year, row.start_month)) return 'upcoming'
  if (at > periodIndex(row.end_year, row.end_month)) return 'finished'
  return 'running'
}

export interface TargetLine {
  target: number
  /**
   * What counts toward the target.
   *
   * The money PAID to the supplier plus the commission they gave back, not the
   * value of what was ordered. The caller adds the two before passing them, and
   * the name says so rather than calling it "bought".
   */
  achieved: number
  met: boolean
  /** Still to pay. Zero once met. */
  remaining: number
  /** 0-100, clamped. */
  percent: number
}

/**
 * Where the supplier stands against this month's target.
 *
 * Clamped at a hundred because a progress bar past its own end reads as a
 * rendering fault rather than as good news; the figures beside it say how far
 * over the target it went.
 */
export function targetLine(monthly: MonthlyTarget, achieved: number): TargetLine {
  const target = roundTaka(monthly.target)
  const done = roundTaka(achieved)

  return {
    target,
    achieved: done,
    met: target > 0 && done >= target,
    remaining: target > 0 ? Math.max(0, roundTaka(target - done)) : 0,
    percent: target > 0 ? Math.min(100, Math.max(0, Math.round((done / target) * 100))) : 0,
  }
}
