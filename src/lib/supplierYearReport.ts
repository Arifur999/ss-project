import { isCashCommission, isCreditedCommission, type IncomeLike, type PaymentLike, type PurchaseLike, type SupplierLike } from './supplierBook'
import { monthlyTargetFor, type TargetRow } from './supplierTargets'
import { roundTaka } from './utils'

// ---------------------------------------------------------------------------
// A year of paying a supplier against the target agreed with them.
//
// Nine figures a month: what was agreed, what was paid, what commission came
// back, the two added, how far that got, whether it fell short or went over,
// what has been paid so far in the year, and what is left of the year's target.
//
// What counts toward a target is money PAID plus commission received - not the
// value of what was ordered. The design says so in both languages and with a
// worked example: order five lakh, pay ten, and ten lakh counts. Every figure
// below follows that, which is why there is no "bought" column here.
// ---------------------------------------------------------------------------

export interface ReportMonth {
  /** 1-12. */
  month: number
  /** Agreed for the month. Zero where no target covers it. */
  target: number
  /** Cash that reached the supplier in the month, on bills and afterwards. */
  paid: number
  /** Commission earned in the month, cash and credited together. */
  commission: number
  /** The two added: what counts toward the target. */
  achieved: number
  /** Achieved against target, 0-100 and clamped. Zero where there is no target. */
  percent: number
  /**
   * Achieved less target. Positive means more was paid than agreed, negative
   * means it fell short. Zero where there is no target to be short of.
   */
  diff: number
  /** Achieved from January up to and including this month. */
  cumulative: number
  /** The year's whole target less `cumulative`, floored at zero. */
  leftForYear: number
}

export interface YearReport {
  /** Always exactly twelve, January first, zeros included. */
  months: ReportMonth[]
  /** The year's totals. `cumulative` and `leftForYear` are December's. */
  total: ReportMonth
}

const dayOf = (value: unknown) => String(value || '').slice(0, 10)
const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}`

/**
 * One year for one supplier, or for all of them together.
 *
 * `supplierId` empty means every supplier. Note that the per-supplier views
 * need not add up to the all-suppliers one: a payment row with no supplier
 * against it counts under "all" and under nobody individually. That is what
 * the filter means rather than a fault to be patched.
 */
export function supplierYearReport(input: {
  year: number
  supplierId?: string
  suppliers?: SupplierLike[]
  purchases: PurchaseLike[]
  payments: PaymentLike[]
  incomes?: IncomeLike[]
  targets?: TargetRow[]
}): YearReport {
  const wanted = String(input.supplierId || '')
  const mine = (id: unknown) => !wanted || String(id || '') === wanted

  const months: ReportMonth[] = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    target: 0, paid: 0, commission: 0, achieved: 0,
    percent: 0, diff: 0, cumulative: 0, leftForYear: 0,
  }))

  /** Which of the twelve a stored date falls in, or 0 for another year. */
  const bucketOf = (date: unknown) => {
    const day = dayOf(date)
    if (day.slice(0, 4) !== String(input.year)) return 0
    const month = Number(day.slice(5, 7))
    return month >= 1 && month <= 12 ? month : 0
  }

  // Money handed over when a bill was entered. The other channel is below, and
  // the two do not overlap: entering a bill writes paid_amount and no payment
  // row, so counting only the rows would miss the rest.
  for (const purchase of input.purchases) {
    if (!mine(purchase.supplier_id)) continue
    const bucket = bucketOf(purchase.date)
    if (!bucket) continue
    months[bucket - 1].paid = roundTaka(months[bucket - 1].paid + roundTaka(purchase.paid_amount))
  }

  for (const payment of input.payments) {
    if (!mine(payment.supplier_id)) continue
    const bucket = bucketOf(payment.date)
    if (!bucket) continue
    months[bucket - 1].paid = roundTaka(months[bucket - 1].paid + roundTaka(payment.amount))
  }

  for (const income of input.incomes || []) {
    if (!mine(income.supplier_id)) continue
    // A damage refund is neither kind of commission: it is goods going back,
    // and counting it would put breakages in a column read as earnings.
    if (!isCreditedCommission(income) && !isCashCommission(income)) continue
    const bucket = bucketOf(income.date)
    if (!bucket) continue
    months[bucket - 1].commission = roundTaka(months[bucket - 1].commission + roundTaka(income.amount))
  }

  // Targets, then everything that depends on a running total, in one pass.
  const targets = (input.targets || []).filter(row => mine(row.supplier_id))
  for (const row of months) {
    for (const target of targets) {
      const monthly = monthlyTargetFor([target], String(target.supplier_id || ''), monthKey(input.year, row.month))
      if (monthly) row.target = roundTaka(row.target + monthly.target)
    }
    row.achieved = roundTaka(row.paid + row.commission)
    row.percent = row.target > 0
      ? Math.min(100, Math.max(0, Math.round((row.achieved / row.target) * 100)))
      : 0
    // No target means nothing to be short of, rather than short by everything.
    row.diff = row.target > 0 ? roundTaka(row.achieved - row.target) : 0
  }

  const yearTarget = roundTaka(months.reduce((sum, row) => sum + row.target, 0))
  let running = 0
  for (const row of months) {
    running = roundTaka(running + row.achieved)
    row.cumulative = running
    row.leftForYear = Math.max(0, roundTaka(yearTarget - running))
  }

  const sum = (pick: (row: ReportMonth) => number) => roundTaka(months.reduce((total, row) => total + pick(row), 0))
  const achieved = sum(row => row.achieved)
  const december = months[11]

  return {
    months,
    total: {
      month: 0,
      target: yearTarget,
      paid: sum(row => row.paid),
      commission: sum(row => row.commission),
      achieved,
      percent: yearTarget > 0 ? Math.min(100, Math.max(0, Math.round((achieved / yearTarget) * 100))) : 0,
      diff: yearTarget > 0 ? roundTaka(achieved - yearTarget) : 0,
      // December's, not a sum of twelve running totals - adding those would
      // produce a number that means nothing.
      cumulative: december.cumulative,
      leftForYear: december.leftForYear,
    },
  }
}
