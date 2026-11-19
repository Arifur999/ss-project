import { describe, expect, it } from 'vitest'
import { monthOf, supplierTransactions, txMonthTotals, txTotals } from './supplierTransactions'

const suppliers = [
  { id: 'sup-a', company_name: 'Hatim Furniture' },
  { id: 'sup-b', name: 'New Cane' },
]

const payments = [
  { id: 'p1', supplier_id: 'sup-a', amount: 50_000, date: '2026-11-05', account_name: 'bKash', notes: 'cheque 44' },
]

const incomes = [
  { id: 'i1', supplier_id: 'sup-a', income_type: 'supplier', amount: 12_000, account_id: 'acc-1', account_name: 'Cash', date: '2026-11-10' },
  { id: 'i2', supplier_id: 'sup-b', income_type: 'supplier', amount: 3_000, account_id: null, date: '2026-11-12', notes: 'off the due' },
  { id: 'i3', supplier_id: 'sup-a', income_type: 'supplier', amount: 9_000, account_id: null, damage_entry_id: 'd1', date: '2026-11-15' },
]

describe('supplierTransactions', () => {
  it('brings both tables into one list', () => {
    const rows = supplierTransactions({ suppliers, payments, incomes })
    expect(rows).toHaveLength(4)
    expect(rows.map(row => row.kind).sort()).toEqual(['commission', 'commission', 'payment', 'return'])
  })

  it('tells a credited commission from a cash one', () => {
    const rows = supplierTransactions({ suppliers, payments, incomes })
    expect(rows.find(row => row.rowId === 'i1')?.credited).toBe(false)
    expect(rows.find(row => row.rowId === 'i2')?.credited).toBe(true)
  })

  it('reads goods sent back as its own kind, not as commission', () => {
    // Otherwise the Commission figure would include breakages.
    const rows = supplierTransactions({ suppliers, payments, incomes })
    const returned = rows.find(row => row.rowId === 'i3')
    expect(returned?.kind).toBe('return')
    expect(returned?.credited).toBe(false)
  })

  it('leaves income that belongs to another part of the business alone', () => {
    // The Loan module books profit received as Other Income with type "other".
    const rows = supplierTransactions({
      suppliers,
      payments: [],
      incomes: [{ id: 'x', income_type: 'other', amount: 5_000, account_id: 'acc-1', date: '2026-11-01' }],
    })
    expect(rows).toHaveLength(0)
  })

  it('names the supplier on every row', () => {
    const rows = supplierTransactions({ suppliers, payments, incomes })
    expect(rows.find(row => row.rowId === 'p1')?.supplierName).toBe('Hatim Furniture')
    expect(rows.find(row => row.rowId === 'i2')?.supplierName).toBe('New Cane')
  })

  /**
   * A deleted supplier does not delete the money.
   *
   * The row stays with an empty name rather than being dropped: it moved real
   * money, and a list that quietly omitted it would not add up to what the
   * accounts say.
   */
  it('keeps a row whose supplier is gone', () => {
    const rows = supplierTransactions({ suppliers: [], payments, incomes: [] })
    expect(rows).toHaveLength(1)
    expect(rows[0].supplierName).toBe('')
    expect(rows[0].amount).toBe(50_000)
  })

  it('runs newest first', () => {
    const rows = supplierTransactions({ suppliers, payments, incomes })
    const dates = rows.map(row => row.date)
    expect(dates).toEqual([...dates].sort().reverse())
  })

  it('says which table a row came from, so an edit knows where to write', () => {
    const rows = supplierTransactions({ suppliers, payments, incomes })
    expect(rows.find(row => row.rowId === 'p1')?.source).toBe('payment')
    expect(rows.find(row => row.rowId === 'i2')?.source).toBe('income')
  })
})

describe('txTotals', () => {
  it('adds each kind up on its own', () => {
    const totals = txTotals(supplierTransactions({ suppliers, payments, incomes }))
    expect(totals.count).toBe(4)
    expect(totals.payment).toBe(50_000)
    expect(totals.returns).toBe(9_000)
  })

  /**
   * Commission is reported three ways because the two kinds answer different
   * questions: what the supplier gave, what reached an account, and what came
   * off a due. One figure would leave the owner unable to reconcile either.
   */
  it('splits commission into cash and credited, and still gives the whole', () => {
    const totals = txTotals(supplierTransactions({ suppliers, payments, incomes }))
    expect(totals.commission).toBe(15_000)
    expect(totals.commissionCash).toBe(12_000)
    expect(totals.commissionCredited).toBe(3_000)
    expect(totals.commissionCash + totals.commissionCredited).toBe(totals.commission)
  })

  it('counts an empty list as zero everywhere, not as nothing to show', () => {
    expect(txTotals([])).toEqual({
      count: 0, payment: 0, commission: 0, commissionCredited: 0, commissionCash: 0, returns: 0,
    })
  })
})

describe('txMonthTotals', () => {
  it('keeps a neighbouring month out', () => {
    const rows = supplierTransactions({
      suppliers,
      payments: [...payments, { id: 'p2', supplier_id: 'sup-a', amount: 7_000, date: '2026-10-31' }],
      incomes: [],
    })
    expect(txMonthTotals(rows, '2026-11').payment).toBe(50_000)
    expect(txMonthTotals(rows, '2026-10').payment).toBe(7_000)
  })

  it('reads the month off the stored text, so no timezone moves a row', () => {
    expect(monthOf('2026-11-01')).toBe('2026-11')
    expect(monthOf('2026-11-01T00:30:00.000Z')).toBe('2026-11')
  })
})
