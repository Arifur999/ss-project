import { describe, expect, it } from 'vitest'
import { discountPct, formatPct, ledgerTotals, rowProfit } from './customerLedger'

const sale = (over: Record<string, any> = {}) => ({
  entry_type: 'sale',
  previous_due: 0,
  purchase: 10000,
  discount: 0,
  payment: 0,
  current_due: 10000,
  cost: 6000,
  ...over,
})

const payment = (over: Record<string, any> = {}) => ({
  entry_type: 'payment',
  previous_due: 10000,
  purchase: 0,
  discount: 0,
  payment: 5000,
  current_due: 5000,
  ...over,
})

describe('discountPct', () => {
  it('is a share of the invoice on a sale', () => {
    expect(discountPct(sale({ purchase: 10000, discount: 1500 }))).toBe(15)
  })

  /**
   * A discount given while collecting money comes off the DUE, not off a
   * purchase - there is no purchase on that row to take it from.
   */
  it('is a share of what was owed on a payment', () => {
    expect(discountPct(payment({ previous_due: 10000, discount: 500 }))).toBe(5)
  })

  it('says nothing when nothing was discounted', () => {
    expect(discountPct(sale({ discount: 0 }))).toBeNull()
    expect(discountPct(payment({ discount: 0 }))).toBeNull()
  })

  /** A discount against no balance is not infinity percent. */
  it('does not divide by zero', () => {
    expect(discountPct({ purchase: 0, previous_due: 0, discount: 300 })).toBe(30000)
    expect(Number.isFinite(discountPct({ purchase: 0, previous_due: 0, discount: 300 })!)).toBe(true)
  })
})

describe('rowProfit', () => {
  it('is the sale less its discount less what the goods cost', () => {
    expect(rowProfit(sale({ purchase: 10000, discount: 1000, cost: 6000 }))).toBe(3000)
  })

  it('can be negative, and says so', () => {
    expect(rowProfit(sale({ purchase: 5000, discount: 0, cost: 6000 }))).toBe(-1000)
  })

  /**
   * Collecting money earns nothing. A zero in that column would drag the eye
   * down a list of real profits as though the shop had broken even on it.
   */
  it('is nothing at all on a payment row', () => {
    expect(rowProfit(payment())).toBeNull()
  })

  it('treats a missing cost as nothing rather than NaN', () => {
    expect(rowProfit({ purchase: 10000, discount: 0 })).toBe(10000)
  })
})

describe('ledgerTotals', () => {
  const rows = [
    sale({ purchase: 10000, discount: 1000, payment: 4000, cost: 6000, current_due: 5000 }),
    payment({ previous_due: 5000, payment: 2000, discount: 500, current_due: 2500 }),
  ]

  it('adds up every column the table shows', () => {
    const totals = ledgerTotals(rows, 1500)
    expect(totals.purchase).toBe(10000)
    expect(totals.discount).toBe(1500)
    expect(totals.payment).toBe(6000)
    expect(totals.cost).toBe(6000)
    expect(totals.profit).toBe(3000)
    expect(totals.openingDue).toBe(1500)
  })

  /**
   * Read off the last row, not recomputed. A summary that contradicts the
   * bottom of the column above it is a ledger nobody can argue from.
   */
  it('takes the current due from the last row', () => {
    expect(ledgerTotals(rows, 1500).currentDue).toBe(2500)
  })

  it('falls back to the opening due when there are no rows at all', () => {
    expect(ledgerTotals([], 4500).currentDue).toBe(4500)
    expect(ledgerTotals([], 4500).purchase).toBe(0)
  })
})

describe('formatPct', () => {
  it('drops the decimal when it is whole', () => {
    expect(formatPct(15)).toBe('15%')
  })

  it('keeps one decimal when it is not', () => {
    expect(formatPct(12.345)).toBe('12.3%')
  })

  it('prints nothing for nothing', () => {
    expect(formatPct(null)).toBe('')
    expect(formatPct(Number.NaN)).toBe('')
  })
})
