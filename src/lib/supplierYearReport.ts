import { isCashCommission, isCreditedCommission, type IncomeLike, type PaymentLike, type PurchaseLike, type SupplierLike } from './supplierBook'
import { monthlyTargetFor, type TargetRow } from './supplierTargets'
import { paidOnPurchaseBills, purchaseItemDeposit, supplierOpeningBalance } from './purchaseAmounts'
import { roundTaka } from './utils'

// ---------------------------------------------------------------------------
// A year of buying against target, month by month.
//
// Seven figures a month: what was agreed, what was bought, how far that got,
// what was paid, what commission came back, and where the account stood when
// the month closed.
//
// The last one is why this module exists rather than the page adding things up.
// "Due at month end" is a running balance, so it cannot be worked out from the
// year alone - everything that happened before January has to be carried in,
// or every figure in the column is wrong by the same amount and nothing on the
// screen says so.
// ---------------------------------------------------------------------------

export interface ReportMonth {
  /** 1-12. */
  month: number
  /** Agreed for the month. Zero where no target covers it. */
  target: number
  /** Bills dated in the month, after the incentive written on them. */
  bought: number
  /** Cash that reached the supplier in the month, both channels. */
  paid: number
  /** Commission earned in the month, cash and credited together. */
  commission: number
  /** The part of it that settled a due, which is what moves the balance. */
  commissionCredited: number
  /** Bought against target, 0-100 and clamped. Zero where there is no target. */
  achieved: number
  /** Where the account stood when the month closed. Negative: you owe. */
  dueAtEnd: number
}

export interface YearReport {
  /** Always exactly twelve, January first, zeros included. */
  months: ReportMonth[]
  /** The year's totals. `dueAtEnd` is December's, not a sum of twelve. */
  total: ReportMonth
  /** Where the account stood before January. */
  openingBefore: number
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
  suppliers: SupplierLike[]
  purchases: PurchaseLike[]
  payments: PaymentLike[]
  incomes?: IncomeLike[]
  targets?: TargetRow[]
}): YearReport {
  const wanted = String(input.supplierId || '')
  const mine = (id: unknown) => !wanted || String(id || '') === wanted

  const suppliers = input.suppliers.filter(supplier => !wanted || String(supplier.id) === wanted)
  const incomes = (input.incomes || []).filter(row => mine(row.supplier_id))
  const purchases = input.purchases.filter(row => mine(row.supplier_id))
  const payments = input.payments.filter(row => mine(row.supplier_id))
  const targets = (input.targets || []).filter(row => mine(row.supplier_id))

  const months: ReportMonth[] = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    target: 0, bought: 0, paid: 0, commission: 0, commissionCredited: 0,
    achieved: 0, dueAtEnd: 0,
  }))

  // Where the account stood before the year opened: the suppliers' own opening
  // balances, then every movement dated before January.
  const firstDay = `${input.year}-01-01`
  let openingBefore = suppliers.reduce((sum, supplier) => sum + supplierOpeningBalance(supplier), 0)

  const bucketOf = (date: unknown) => {
    const day = dayOf(date)
    if (day.slice(0, 4) !== String(input.year)) return day && day < firstDay ? 'before' : 'after'
    const month = Number(day.slice(5, 7))
    return month >= 1 && month <= 12 ? month : 'after'
  }

  for (const purchase of purchases) {
    const owed = (purchase.purchase_items || []).reduce((sum, item) => sum + purchaseItemDeposit(item), 0)
    const onBill = paidOnPurchaseBills([purchase])
    const bucket = bucketOf(purchase.date)

    if (bucket === 'before') { openingBefore = roundTaka(openingBefore - owed + onBill); continue }
    if (bucket === 'after') continue

    const row = months[bucket - 1]
    row.bought = roundTaka(row.bought + owed)
    row.paid = roundTaka(row.paid + onBill)
  }

  for (const payment of payments) {
    const amount = roundTaka(payment.amount)
    const bucket = bucketOf(payment.date)
    if (bucket === 'before') { openingBefore = roundTaka(openingBefore + amount); continue }
    if (bucket === 'after') continue
    months[bucket - 1].paid = roundTaka(months[bucket - 1].paid + amount)
  }

  for (const income of incomes) {
    const credited = isCreditedCommission(income)
    // A damage refund is neither: it is goods going back, not commission, and
    // counting it here would put breakages in the Commission column.
    if (!credited && !isCashCommission(income)) continue

    const amount = roundTaka(income.amount)
    const bucket = bucketOf(income.date)
    if (bucket === 'before') {
      if (credited) openingBefore = roundTaka(openingBefore + amount)
      continue
    }
    if (bucket === 'after') continue

    const row = months[bucket - 1]
    row.commission = roundTaka(row.commission + amount)
    if (credited) row.commissionCredited = roundTaka(row.commissionCredited + amount)
  }

  // Targets, then the running balance, in one pass forward through the year.
  let running = openingBefore
  for (const row of months) {
    for (const target of targets) {
      const monthly = monthlyTargetFor([target], String(target.supplier_id || ''), monthKey(input.year, row.month))
      if (monthly) row.target = roundTaka(row.target + monthly.target)
    }
    row.achieved = row.target > 0
      ? Math.min(100, Math.max(0, Math.round((row.bought / row.target) * 100)))
      : 0

    running = roundTaka(running - row.bought + row.paid + row.commissionCredited)
    row.dueAtEnd = running
  }

  const sum = (pick: (row: ReportMonth) => number) => roundTaka(months.reduce((total, row) => total + pick(row), 0))
  const target = sum(row => row.target)
  const bought = sum(row => row.bought)

  return {
    months,
    total: {
      month: 0,
      target,
      bought,
      paid: sum(row => row.paid),
      commission: sum(row => row.commission),
      commissionCredited: sum(row => row.commissionCredited),
      achieved: target > 0 ? Math.min(100, Math.max(0, Math.round((bought / target) * 100))) : 0,
      // December's closing balance, not a sum of twelve running balances -
      // adding those would produce a number that means nothing.
      dueAtEnd: months[11].dueAtEnd,
    },
    openingBefore,
  }
}
