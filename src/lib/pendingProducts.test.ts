import { describe, expect, it } from 'vitest'
import {
  LATE_DAYS, ageInDays, filterPending, groupBySupplier, pendingLines, pendingSuppliers, pendingTotals, unitCost, upcomingByProduct,
} from './pendingProducts'

const TODAY = new Date('2026-11-25T09:00:00')

const order = (over: Record<string, any> = {}) => ({
  id: 'po-1',
  si_no: 'PO-2611-4620',
  date: '2026-11-20',
  supplier_id: 'sup-1',
  supplier_name: 'New Cane Furniture',
  shipping_status: 'pending',
  purchase_items: [item()],
  ...over,
})

const item = (over: Record<string, any> = {}) => ({
  id: 'it-1',
  product_id: 'pr-1',
  product_code: '188351',
  product_name: 'Dolna',
  qty: 10,
  received_qty: 0,
  actual_dp: 1000,
  dp_price: 1200,
  discount_pct: 10,
  ...over,
})

describe('unitCost', () => {
  it('uses what the purchase form worked out', () => {
    expect(unitCost(item())).toBe(1000)
  })

  /**
   * actual_dp defaults to 0 and older rows were saved without it. The list
   * price is NOT the answer: pending goods would then be valued above what is
   * owed for them, which is the same mistake opening stock once made.
   */
  it('falls back to the discounted price, not the list price', () => {
    expect(unitCost(item({ actual_dp: 0 }))).toBe(1080)
    expect(unitCost(item({ actual_dp: null, discount_pct: 0 }))).toBe(1200)
  })

  it('is zero when there is no price at all', () => {
    expect(unitCost({ id: 'x' })).toBe(0)
  })
})

describe('ageInDays', () => {
  it('counts whole days since the order', () => {
    expect(ageInDays('2026-11-20', TODAY)).toBe(5)
  })

  it('is zero for today, not one', () => {
    expect(ageInDays('2026-11-25', TODAY)).toBe(0)
  })

  /** A date typed in the future is not a negative wait. */
  it('never goes negative', () => {
    expect(ageInDays('2026-12-10', TODAY)).toBe(0)
  })

  it('says nothing rather than NaN for a date it cannot read', () => {
    expect(ageInDays('', TODAY)).toBe(0)
    expect(ageInDays('not a date', TODAY)).toBe(0)
  })
})

describe('pendingLines', () => {
  it('is ordered minus received', () => {
    const [line] = pendingLines([order({ purchase_items: [item({ qty: 10, received_qty: 4 })] })], TODAY)
    expect(line.pending).toBe(6)
    expect(line.value).toBe(6000)
  })

  it('drops a line that has fully arrived', () => {
    expect(pendingLines([order({ purchase_items: [item({ qty: 5, received_qty: 5 })] })], TODAY)).toEqual([])
  })

  /**
   * Over-receiving happens (a supplier sends 11 against an order of 10).
   * It is not a negative pending quantity, and it must not subtract itself
   * from another line's total.
   */
  it('treats an over-received line as nothing pending', () => {
    expect(pendingLines([order({ purchase_items: [item({ qty: 5, received_qty: 7 })] })], TODAY)).toEqual([])
  })

  it('calls a part-delivered line partial and an untouched one pending', () => {
    const lines = pendingLines([order({
      purchase_items: [item({ id: 'a', received_qty: 0 }), item({ id: 'b', received_qty: 3 })],
    })], TODAY)
    expect(lines.map(l => l.status)).toEqual(['pending', 'partial'])
  })

  it('marks a line late only once it is past the limit', () => {
    const onTheLine = pendingLines([order({ date: '2026-11-10' })], TODAY)[0]
    const overIt = pendingLines([order({ date: '2026-11-09' })], TODAY)[0]
    expect(onTheLine.ageDays).toBe(LATE_DAYS)
    expect(onTheLine.late).toBe(false)
    expect(overIt.late).toBe(true)
  })

  /**
   * An order that was called off owes nothing, and a deleted one is not on
   * the books at all. Listing either sends somebody to telephone a supplier
   * about goods nobody is waiting for.
   */
  it('leaves out cancelled and deleted orders', () => {
    expect(pendingLines([order({ shipping_status: 'cancelled' })], TODAY)).toEqual([])
    expect(pendingLines([order({ deleted_at: '2026-11-21' })], TODAY)).toEqual([])
  })

  it('survives an order with no items at all', () => {
    expect(pendingLines([order({ purchase_items: null })], TODAY)).toEqual([])
    expect(pendingLines([], TODAY)).toEqual([])
  })

  it('carries the item id, because that is what a receive memo points at', () => {
    const [line] = pendingLines([order()], TODAY)
    expect(line.id).toBe('it-1')
    expect(line.purchaseId).toBe('po-1')
  })
})

describe('filterPending', () => {
  const lines = pendingLines([
    order({ id: 'po-1', si_no: 'PO-1', supplier_name: 'Cane Co', purchase_items: [item({ id: 'a', product_name: 'Dolna', product_code: '111' })] }),
    order({ id: 'po-2', si_no: 'PO-2', supplier_name: 'Wood Ltd', purchase_items: [item({ id: 'b', product_name: 'Almari', product_code: '222', received_qty: 2 })] }),
  ], TODAY)

  it('matches product, code, order number or supplier', () => {
    expect(filterPending(lines, { query: 'dolna' }).map(l => l.id)).toEqual(['a'])
    expect(filterPending(lines, { query: '222' }).map(l => l.id)).toEqual(['b'])
    expect(filterPending(lines, { query: 'po-2' }).map(l => l.id)).toEqual(['b'])
    expect(filterPending(lines, { query: 'wood' }).map(l => l.id)).toEqual(['b'])
  })

  it('ignores case and surrounding spaces', () => {
    expect(filterPending(lines, { query: '  DOLNA ' }).map(l => l.id)).toEqual(['a'])
  })

  it('narrows to one supplier', () => {
    expect(filterPending(lines, { supplier: 'Wood Ltd' }).map(l => l.id)).toEqual(['b'])
  })

  it('narrows to a status, and "all" means all', () => {
    expect(filterPending(lines, { status: 'partial' }).map(l => l.id)).toEqual(['b'])
    expect(filterPending(lines, { status: 'all' })).toHaveLength(2)
    expect(filterPending(lines)).toHaveLength(2)
  })
})

describe('groupBySupplier', () => {
  const lines = pendingLines([
    order({ id: 'po-1', supplier_name: 'Small', purchase_items: [item({ id: 'a', qty: 2 })] }),
    order({ id: 'po-2', supplier_name: 'Big', purchase_items: [item({ id: 'b', qty: 9 })] }),
    order({ id: 'po-3', supplier_name: 'Big', date: '2026-10-01', purchase_items: [item({ id: 'c', qty: 1 })] }),
  ], TODAY)

  it('puts the company owing most first', () => {
    expect(groupBySupplier(lines).map(g => g.supplier)).toEqual(['Big', 'Small'])
  })

  it('counts the orders behind a company, not just the lines', () => {
    const [big] = groupBySupplier(lines)
    expect(big.orders).toBe(2)
    expect(big.products).toBe(2)
    expect(big.qty).toBe(10)
  })

  it('puts the longest wait at the top of a company', () => {
    const [big] = groupBySupplier(lines)
    expect(big.lines.map(l => l.id)).toEqual(['c', 'b'])
    expect(big.lateCount).toBe(1)
  })
})

describe('pendingTotals', () => {
  it('adds up quantity, money, orders and companies', () => {
    const lines = pendingLines([
      order({ id: 'po-1', supplier_name: 'A', purchase_items: [item({ id: 'a', qty: 3 })] }),
      order({ id: 'po-2', supplier_name: 'B', purchase_items: [item({ id: 'b', qty: 2 })] }),
    ], TODAY)
    expect(pendingTotals(lines)).toEqual({ qty: 5, value: 5000, orders: 2, suppliers: 2, late: 0 })
  })

  it('is all zeroes on an empty list rather than NaN', () => {
    expect(pendingTotals([])).toEqual({ qty: 0, value: 0, orders: 0, suppliers: 0, late: 0 })
  })
})

describe('pendingSuppliers', () => {
  it('lists each company once, in name order', () => {
    const lines = pendingLines([
      order({ id: 'po-1', supplier_name: 'Zed' }),
      order({ id: 'po-2', supplier_name: 'Able' }),
      order({ id: 'po-3', supplier_name: 'Zed' }),
    ], TODAY)
    expect(pendingSuppliers(lines)).toEqual(['Able', 'Zed'])
  })
})

describe('upcomingByProduct', () => {
  it('adds what is still to come across every open order', () => {
    const upcoming = upcomingByProduct([
      order({ id: 'po-1', purchase_items: [item({ qty: 2, received_qty: 0 })] }),
      order({ id: 'po-2', purchase_items: [item({ id: 'it-2', qty: 5, received_qty: 3 })] }),
    ])
    expect(upcoming).toEqual({ 'pr-1': 4 })
  })

  it('leaves out received, cancelled and deleted orders', () => {
    const upcoming = upcomingByProduct([
      order({ id: 'po-1', purchase_items: [item({ qty: 2, received_qty: 2 })] }),
      order({ id: 'po-2', shipping_status: 'cancelled' }),
      order({ id: 'po-3', deleted_at: '2026-11-21' }),
      order({ id: 'po-4', purchase_items: [item({ id: 'it-4', product_id: null })] }),
    ])
    expect(upcoming).toEqual({})
  })
})
