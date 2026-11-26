// ---------------------------------------------------------------------------
// The customer ledger's arithmetic.
//
// The running balance itself is built where the rows are loaded; what lives
// here is everything the ledger reports ABOUT those rows - the discount as a
// percentage, what the goods cost, what was made on them, and the totals
// underneath. Those are the figures an owner reads an argument off, so they
// are kept out of the page and tested.
// ---------------------------------------------------------------------------

export interface LedgerRowLike {
  entry_type?: string
  previous_due?: number
  purchase?: number
  discount?: number
  payment?: number
  current_due?: number
  /** What the goods on this row cost the shop. Sale rows only. */
  cost?: number
}

const num = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/**
 * A discount as a percentage of what it came off.
 *
 * For a sale that is the invoice; for a payment it is what was owed before
 * it, because a discount given while collecting money is a reduction of the
 * due, not of a purchase. null when nothing was discounted - a row printing
 * "0%" invites the reader to work out 0% of what.
 */
export function discountPct(row: LedgerRowLike): number | null {
  const discount = num(row?.discount)
  if (discount <= 0) return null

  const base = num(row?.purchase) > 0 ? num(row.purchase) : Math.max(num(row?.previous_due), 1)
  if (base <= 0) return null
  return (discount / base) * 100
}

/**
 * What was made on this row: the goods, less what was knocked off, less what
 * they cost.
 *
 * null on a payment row - collecting money earns nothing, and a zero there
 * would drag the eye down a column of real profits.
 */
export function rowProfit(row: LedgerRowLike): number | null {
  if (num(row?.purchase) <= 0) return null
  return num(row.purchase) - num(row?.discount) - num(row?.cost)
}

export interface LedgerTotals {
  openingDue: number
  purchase: number
  discount: number
  payment: number
  cost: number
  profit: number
  currentDue: number
}

/**
 * The figures under the table.
 *
 * currentDue is read off the LAST row rather than recomputed, so the summary
 * cannot disagree with the bottom of the column above it - the two were
 * computed differently once, and a ledger whose total contradicts its own
 * last line is one nobody can argue from.
 */
export function ledgerTotals(rows: LedgerRowLike[], openingDue: number): LedgerTotals {
  const list = rows || []
  const totals = list.reduce<{ purchase: number; discount: number; payment: number; cost: number; profit: number }>(
    (sum, row) => {
      sum.purchase += num(row?.purchase)
      sum.discount += num(row?.discount)
      sum.payment += num(row?.payment)
      sum.cost += num(row?.cost)
      const profit = rowProfit(row)
      if (profit !== null) sum.profit += profit
      return sum
    },
    { purchase: 0, discount: 0, payment: 0, cost: 0, profit: 0 },
  )

  const last = list[list.length - 1]
  return {
    openingDue: num(openingDue),
    ...totals,
    currentDue: last ? num(last.current_due) : num(openingDue),
  }
}

/** Percentages as the table prints them: one decimal, and none when it is whole. */
export function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return ''
  const rounded = Math.round(value * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`
}
