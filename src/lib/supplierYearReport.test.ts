import { describe, expect, it } from 'vitest'
import { supplierYearReport } from './supplierYearReport'

const bill = (date: string, paid: number) => ({
  supplier_id: 'sup-a', date, si_no: 'PO', paid_amount: paid,
  purchase_items: [{ total_amount: 999_999, sp_amount: 0 }],
})

const base = { year: 2026, purchases: [], payments: [] }

const targets = [{
  supplier_id: 'sup-a',
  start_year: 2026, start_month: 1, end_year: 2026, end_month: 12,
  total_amount: 4_800_000,
}]

describe('supplierYearReport', () => {
  it('always gives twelve months, January first', () => {
    const report = supplierYearReport(base)
    expect(report.months).toHaveLength(12)
    expect(report.months.map(row => row.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })

  /**
   * The rule the whole report turns on: what counts is money paid, not the
   * value of what was ordered. The bill below is for nearly ten lakh and only
   * the 30,000 handed over against it may appear.
   */
  it('counts money paid, never the value of what was ordered', () => {
    const report = supplierYearReport({ ...base, purchases: [bill('2026-03-10', 30_000)] })
    expect(report.months[2].paid).toBe(30_000)
    expect(report.total.paid).toBe(30_000)
  })

  it('counts both payment channels in the month', () => {
    // Entering a bill writes paid_amount and no payment row, so counting only
    // the rows would miss the rest.
    const report = supplierYearReport({
      ...base,
      purchases: [bill('2026-03-10', 30_000)],
      payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 20_000, date: '2026-03-20' }],
    })
    expect(report.months[2].paid).toBe(50_000)
  })

  it('adds payment and commission into what was achieved', () => {
    const report = supplierYearReport({
      ...base,
      payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 90_000, date: '2026-04-01' }],
      incomes: [{ id: 'i1', supplier_id: 'sup-a', income_type: 'supplier', amount: 10_000, account_id: 'acc-1', date: '2026-04-05' }],
    })
    const april = report.months[3]
    expect(april.paid).toBe(90_000)
    expect(april.commission).toBe(10_000)
    expect(april.achieved).toBe(100_000)
  })

  it('counts commission cut off a due as well as commission paid in cash', () => {
    const report = supplierYearReport({
      ...base,
      incomes: [
        { id: 'i1', supplier_id: 'sup-a', income_type: 'supplier', amount: 9_000, account_id: 'acc-1', date: '2026-04-05' },
        { id: 'i2', supplier_id: 'sup-a', income_type: 'supplier', amount: 1_000, account_id: null, date: '2026-04-06' },
      ],
    })
    expect(report.months[3].commission).toBe(10_000)
  })

  it('keeps a damage refund out of the commission column', () => {
    const report = supplierYearReport({
      ...base,
      incomes: [{ id: 'r1', supplier_id: 'sup-a', income_type: 'supplier', amount: 5_000, account_id: null, damage_entry_id: 'd1', date: '2026-04-05' }],
    })
    expect(report.months[3].commission).toBe(0)
  })

  it('leaves income from another part of the business alone', () => {
    // The Loan module books profit received as Other Income with type "other".
    const report = supplierYearReport({
      ...base,
      incomes: [{ id: 'x', income_type: 'other', amount: 5_000, account_id: 'acc-1', date: '2026-04-01' }],
    })
    expect(report.total.commission).toBe(0)
  })

  it('ignores a date in another year entirely', () => {
    const report = supplierYearReport({ ...base, purchases: [bill('2027-03-10', 50_000)] })
    expect(report.total.paid).toBe(0)
  })

  describe('against the target', () => {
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

    it('works out how far the paying got, clamped at a hundred', () => {
      const report = supplierYearReport({
        ...base,
        targets,
        payments: [
          { id: 'p1', supplier_id: 'sup-a', amount: 360_000, date: '2026-01-10' },
          { id: 'p2', supplier_id: 'sup-a', amount: 900_000, date: '2026-02-10' },
        ],
      })
      expect(report.months[0].percent).toBe(90)
      expect(report.months[1].percent).toBe(100)
    })

    it('says by how much a month fell short or went over', () => {
      const report = supplierYearReport({
        ...base,
        targets,
        payments: [
          { id: 'p1', supplier_id: 'sup-a', amount: 360_000, date: '2026-01-10' },
          { id: 'p2', supplier_id: 'sup-a', amount: 450_000, date: '2026-02-10' },
        ],
      })
      expect(report.months[0].diff).toBe(-40_000)
      expect(report.months[1].diff).toBe(50_000)
    })

    /**
     * A month with nothing agreed is not a month that fell short by everything
     * it was paid - it is a month with no agreement, so there is nothing to be
     * short of either way.
     */
    it('reports no diff and no percent where there is no target', () => {
      const report = supplierYearReport({
        ...base,
        payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 90_000, date: '2026-01-10' }],
      })
      expect(report.months[0].diff).toBe(0)
      expect(report.months[0].percent).toBe(0)
      expect(report.months[0].achieved).toBe(90_000)
    })
  })

  describe('running through the year', () => {
    const report = () => supplierYearReport({
      ...base,
      targets,
      payments: [
        { id: 'p1', supplier_id: 'sup-a', amount: 400_000, date: '2026-01-10' },
        { id: 'p2', supplier_id: 'sup-a', amount: 300_000, date: '2026-02-10' },
      ],
    })

    it('carries what was paid so far forward, month by month', () => {
      const months = report().months
      expect(months[0].cumulative).toBe(400_000)
      expect(months[1].cumulative).toBe(700_000)
      // A month with nothing in it holds the running total rather than resetting.
      expect(months[2].cumulative).toBe(700_000)
    })

    it('takes what is left of the year off the whole year’s target', () => {
      const months = report().months
      expect(months[0].leftForYear).toBe(4_400_000)
      expect(months[1].leftForYear).toBe(4_100_000)
    })

    it('never shows a negative amount left once the year is beaten', () => {
      // "Left for the year" is what remains to pay, and that cannot be less
      // than nothing.
      const beaten = supplierYearReport({
        ...base,
        targets,
        payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 9_000_000, date: '2026-01-10' }],
      })
      expect(beaten.months[0].leftForYear).toBe(0)
      expect(beaten.months[11].leftForYear).toBe(0)
    })
  })

  describe('the total row', () => {
    const report = () => supplierYearReport({
      ...base,
      targets,
      payments: [
        { id: 'p1', supplier_id: 'sup-a', amount: 400_000, date: '2026-01-10' },
        { id: 'p2', supplier_id: 'sup-a', amount: 300_000, date: '2026-06-10' },
      ],
      incomes: [{ id: 'i1', supplier_id: 'sup-a', income_type: 'supplier', amount: 20_000, account_id: 'acc-1', date: '2026-06-11' }],
    })

    it('adds the columns that can be added', () => {
      const total = report().total
      expect(total.paid).toBe(700_000)
      expect(total.commission).toBe(20_000)
      expect(total.achieved).toBe(720_000)
      expect(total.target).toBe(4_800_000)
    })

    /**
     * Twelve running totals added together is a number that means nothing, so
     * the total row carries December's instead.
     */
    it('takes paid-so-far and left-for-the-year from December', () => {
      const result = report()
      expect(result.total.cumulative).toBe(result.months[11].cumulative)
      expect(result.total.leftForYear).toBe(result.months[11].leftForYear)
      expect(result.total.cumulative).toBe(720_000)
    })
  })

  describe('the supplier filter', () => {
    const payments = [
      { id: 'p1', supplier_id: 'sup-a', amount: 100_000, date: '2026-01-10' },
      { id: 'p2', supplier_id: 'sup-b', amount: 70_000, date: '2026-01-11' },
    ]

    it('shows one supplier only their own payments', () => {
      expect(supplierYearReport({ year: 2026, purchases: [], payments, supplierId: 'sup-b' }).total.paid).toBe(70_000)
    })

    it('empty means everybody', () => {
      expect(supplierYearReport({ year: 2026, purchases: [], payments }).total.paid).toBe(170_000)
    })
  })
})
