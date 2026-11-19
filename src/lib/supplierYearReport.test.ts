import { describe, expect, it } from 'vitest'
import { supplierYearReport } from './supplierYearReport'

const suppliers = [{ id: 'sup-a', name: 'Hatim Furniture' }]

const bill = (date: string, amount: number, over: Record<string, unknown> = {}) => ({
  supplier_id: 'sup-a', date, si_no: 'PO', paid_amount: 0,
  purchase_items: [{ total_amount: amount, sp_amount: 0 }], ...over,
})

const base = { year: 2026, suppliers, purchases: [], payments: [] }

describe('supplierYearReport', () => {
  it('always gives twelve months, January first', () => {
    const report = supplierYearReport(base)
    expect(report.months).toHaveLength(12)
    expect(report.months.map(row => row.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })

  it('buckets a bill into its own month', () => {
    const report = supplierYearReport({ ...base, purchases: [bill('2026-03-10', 100_000)] })
    expect(report.months[2].bought).toBe(100_000)
    expect(report.months[1].bought).toBe(0)
  })

  it('takes the incentive on a bill off what was bought', () => {
    const report = supplierYearReport({
      ...base,
      purchases: [bill('2026-03-10', 100_000, { purchase_items: [{ total_amount: 100_000, sp_amount: 2_000 }] })],
    })
    expect(report.months[2].bought).toBe(98_000)
  })

  it('counts both payment channels in the month', () => {
    const report = supplierYearReport({
      ...base,
      purchases: [bill('2026-03-10', 100_000, { paid_amount: 30_000 })],
      payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 20_000, date: '2026-03-20' }],
    })
    expect(report.months[2].paid).toBe(50_000)
  })

  it('counts both kinds of commission, and marks which one settles a due', () => {
    const report = supplierYearReport({
      ...base,
      incomes: [
        { id: 'i1', supplier_id: 'sup-a', income_type: 'supplier', amount: 9_000, account_id: 'acc-1', date: '2026-04-05' },
        { id: 'i2', supplier_id: 'sup-a', income_type: 'supplier', amount: 1_000, account_id: null, date: '2026-04-06' },
      ],
    })
    expect(report.months[3].commission).toBe(10_000)
    expect(report.months[3].commissionCredited).toBe(1_000)
  })

  it('keeps a damage refund out of the commission column', () => {
    // Goods going back is not commission, and counting it here would put
    // breakages in a column the owner reads as earnings.
    const report = supplierYearReport({
      ...base,
      incomes: [{ id: 'r1', supplier_id: 'sup-a', income_type: 'supplier', amount: 5_000, account_id: null, damage_entry_id: 'd1', date: '2026-04-05' }],
    })
    expect(report.months[3].commission).toBe(0)
  })

  /**
   * The reason this module exists rather than the page adding things up.
   *
   * "Due at month end" is a running balance, so what happened before January
   * has to be carried in. Without it every figure in the column is wrong by
   * the same amount and nothing on the screen would say so.
   */
  it('carries what happened before January into the opening position', () => {
    const report = supplierYearReport({
      year: 2026,
      suppliers: [{ id: 'sup-a', opening_due: 20_000, due_type: 'dena' }],
      purchases: [bill('2025-11-10', 50_000)],
      payments: [{ id: 'p0', supplier_id: 'sup-a', amount: 10_000, date: '2025-12-01' }],
    })
    expect(report.openingBefore).toBe(-60_000)
    expect(report.months[0].dueAtEnd).toBe(-60_000)
  })

  it('runs the balance forward through the year', () => {
    const report = supplierYearReport({
      ...base,
      purchases: [bill('2026-01-10', 100_000)],
      payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 40_000, date: '2026-02-10' }],
    })
    expect(report.months[0].dueAtEnd).toBe(-100_000)
    expect(report.months[1].dueAtEnd).toBe(-60_000)
    // A month with nothing in it holds the balance rather than resetting it.
    expect(report.months[2].dueAtEnd).toBe(-60_000)
  })

  it('lets credited commission move the balance and cash commission not', () => {
    const report = supplierYearReport({
      ...base,
      purchases: [bill('2026-01-10', 100_000)],
      incomes: [
        { id: 'i1', supplier_id: 'sup-a', income_type: 'supplier', amount: 30_000, account_id: 'acc-1', date: '2026-02-01' },
        { id: 'i2', supplier_id: 'sup-a', income_type: 'supplier', amount: 5_000, account_id: null, date: '2026-02-02' },
      ],
    })
    expect(report.months[1].commission).toBe(35_000)
    expect(report.months[1].dueAtEnd).toBe(-95_000)
  })

  it('ignores a date in another year entirely', () => {
    const report = supplierYearReport({ ...base, purchases: [bill('2027-03-10', 100_000)] })
    expect(report.total.bought).toBe(0)
    expect(report.openingBefore).toBe(0)
  })

  describe('targets', () => {
    const targets = [{
      supplier_id: 'sup-a',
      start_year: 2026, start_month: 1, end_year: 2026, end_month: 12,
      total_amount: 4_800_000, commission_rule: 'percent', commission_value: 3,
    }]

    it('divides a period target into each month it covers', () => {
      const report = supplierYearReport({ ...base, targets })
      expect(report.months[0].target).toBe(400_000)
      expect(report.months[11].target).toBe(400_000)
      expect(report.total.target).toBe(4_800_000)
    })

    it('leaves a month the target does not cover at zero', () => {
      const report = supplierYearReport({
        ...base,
        targets: [{ ...targets[0], start_month: 6, end_month: 8, total_amount: 300_000 }],
      })
      expect(report.months[4].target).toBe(0)
      expect(report.months[5].target).toBe(100_000)
      expect(report.months[8].target).toBe(0)
    })

    it('works out how far the buying got, clamped at a hundred', () => {
      const report = supplierYearReport({
        ...base,
        targets,
        purchases: [bill('2026-01-10', 360_000), bill('2026-02-10', 900_000)],
      })
      expect(report.months[0].achieved).toBe(90)
      expect(report.months[1].achieved).toBe(100)
    })

    it('reports no target as zero rather than as fully achieved', () => {
      // A month with nothing agreed and nothing bought is 0 / 0, and calling
      // that 100% would show a year of met targets nobody ever set.
      const report = supplierYearReport(base)
      expect(report.months[0].achieved).toBe(0)
    })
  })

  describe('total', () => {
    it('adds the columns that can be added', () => {
      const report = supplierYearReport({
        ...base,
        purchases: [bill('2026-01-10', 100_000), bill('2026-06-10', 50_000)],
        payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 40_000, date: '2026-02-10' }],
      })
      expect(report.total.bought).toBe(150_000)
      expect(report.total.paid).toBe(40_000)
    })

    /**
     * Twelve running balances added together is a number that means nothing,
     * so the total carries December's closing figure instead.
     */
    it('takes the closing balance from December, not a sum of twelve', () => {
      const report = supplierYearReport({
        ...base,
        purchases: [bill('2026-01-10', 100_000)],
        payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 40_000, date: '2026-02-10' }],
      })
      expect(report.total.dueAtEnd).toBe(-60_000)
      expect(report.total.dueAtEnd).toBe(report.months[11].dueAtEnd)
    })
  })

  describe('the supplier filter', () => {
    const two = [{ id: 'sup-a' }, { id: 'sup-b' }]
    const purchases = [bill('2026-01-10', 100_000), bill('2026-01-11', 70_000, { supplier_id: 'sup-b' })]

    it('shows one supplier only their own buying', () => {
      const report = supplierYearReport({ year: 2026, suppliers: two, purchases, payments: [], supplierId: 'sup-b' })
      expect(report.total.bought).toBe(70_000)
    })

    it('empty means everybody', () => {
      const report = supplierYearReport({ year: 2026, suppliers: two, purchases, payments: [] })
      expect(report.total.bought).toBe(170_000)
    })

    it('adds every supplier’s opening balance for the all-suppliers view', () => {
      const report = supplierYearReport({
        year: 2026,
        suppliers: [{ id: 'sup-a', opening_due: 10_000, due_type: 'dena' }, { id: 'sup-b', opening_due: 4_000, due_type: 'dena' }],
        purchases: [], payments: [],
      })
      expect(report.openingBefore).toBe(-14_000)
    })
  })
})
