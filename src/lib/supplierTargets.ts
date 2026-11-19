import { roundTaka } from './utils'

// ---------------------------------------------------------------------------
// Reading a stored purchase target back as "this month's goal".
//
// A target row holds one figure for a run of months: buy `total_amount` from
// this supplier between start and end. Every screen that shows it has to turn
// that back into a per-month goal, and the Purchase Target report already does
// so by dividing by the month count rather than storing the monthly figure -
// a stored copy could only ever end up disagreeing after an edit.
//
// This module does the same division, plus the half the report could not do
// until targets carried their terms: what meeting the month is worth.
// ---------------------------------------------------------------------------

export interface TargetRow {
  id?: string
  supplier_id?: unknown
  start_year?: unknown
  start_month?: unknown
  end_year?: unknown
  end_month?: unknown
  total_amount?: unknown
  commission_rule?: unknown
  commission_value?: unknown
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
 * At least 1, matching the backend's own `monthsInPeriod`: a period that ends
 * before it starts is a typo rather than a request for a negative number of
 * months, and the validation refuses one at both edges anyway.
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
  rule: string
  /** Per cent for a percent rule; the month's share of the taka for a fixed one. */
  value: number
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
  const rule = String(row.commission_rule || 'none')
  const stored = roundTaka(row.commission_value)

  return {
    row,
    target: roundTaka(roundTaka(row.total_amount) / months),
    rule,
    // A fixed commission is read the same way the target it belongs to is: as a
    // figure for the whole agreement, divided across its months. Taking it as a
    // per-month amount instead would quietly multiply a one-off bonus by twelve
    // over a year-long target, and the two halves of one agreement should not
    // be scaled differently.
    value: rule === 'fixed' ? roundTaka(stored / months) : stored,
    months,
  }
}

export interface PeriodFigures {
  total_amount: number
  commission_value: number
  months: number
}

/**
 * The form's monthly figures as the row the database stores.
 *
 * The owner agrees a target per month - "buy four lakh a month and I'll give
 * you three per cent" - but the table holds one total for the whole stretch,
 * because that is the shape every screen before this one read it in. So the
 * monthly figure is multiplied up here and divided back down in
 * `monthlyTargetFor`, and a test holds the round trip.
 *
 * A fixed commission is multiplied the same way for the same reason the target
 * is: both halves of one agreement are stored on the same footing, so neither
 * can be read as the other's scale by mistake.
 */
export function periodFromMonthly(input: {
  monthly: number
  commission: number
  rule: string
  start_year: number
  start_month: number
  end_year: number
  end_month: number
}): PeriodFigures {
  const months = monthsInPeriod(input)
  const monthly = roundTaka(input.monthly)
  const commission = roundTaka(input.commission)

  return {
    total_amount: roundTaka(monthly * months),
    // A percent is a rate, not an amount: it does not scale with the months.
    commission_value: input.rule === 'fixed' ? roundTaka(commission * months) : commission,
    months,
  }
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
  bought: number
  /** What meeting this month is worth. */
  commission: number
  met: boolean
  /** Still to buy. Zero once met. */
  remaining: number
  /** 0-100, clamped. */
  percent: number
}

/**
 * Where the supplier stands against this month.
 *
 * A percent rule takes its per cent OF THE TARGET, not of what has been bought
 * - the same rule the backend's `commissionValue` follows, and for the same
 * reason: "buy 40,000 more to earn 12,000" is only sayable while the 12,000
 * holds still. Off the running total it would creep up with every bill entered
 * and could never be promised in advance.
 */
export function targetLine(monthly: MonthlyTarget, bought: number): TargetLine {
  const target = roundTaka(monthly.target)
  const done = roundTaka(bought)

  // Nothing is earned by a target of zero: a goal nobody has to reach is not an
  // agreement, and paying out on it would turn every blank target into money.
  const commission =
    target <= 0 || monthly.value <= 0
      ? 0
      : monthly.rule === 'percent'
        ? roundTaka((target * monthly.value) / 100)
        : monthly.rule === 'fixed'
          ? monthly.value
          : 0

  return {
    target,
    bought: done,
    commission,
    met: target > 0 && done >= target,
    remaining: target > 0 ? Math.max(0, roundTaka(target - done)) : 0,
    percent: target > 0 ? Math.min(100, Math.max(0, Math.round((done / target) * 100))) : 0,
  }
}
