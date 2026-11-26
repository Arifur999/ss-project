import { describe, expect, it } from 'vitest'
import {
  daysBetween, filterMemos, memoRows, memoSuppliers, memoTotals, productRows, productTotals, waitBreakdown,
} from './receiveLedger'

const line = (over: Record<string, any> = {}) => ({
  id: 'rc-1',
  received_qty: 2,
  purchase_item: { product_code: '188351', product_name: 'Dolna', qty: 5, actual_dp: 1000, dp_price: 1200, discount_pct: 10 },
  purchase: { id: 'po-1', si_no: 'PO-2611-4620', date: '2026-11-04' },
  ...over,
})

const memo = (over: Record<string, any> = {}) => ({
  id: 'm-1',
  memo_no: 'RCV-2611-1001',
  date: '2026-11-24',
  supplier_name: 'New Cane Furniture',
  vehicle_no: 'Dhaka Metro-Na 14-2231',
  driver_name: 'Kamal Hossain',
  driver_phone: '01700-000114',
  receiver_name: 'Abdul Karim',
  receiver_phone: '01700-000201',
  notes: '',
  purchase_receives: [line()],
  ...over,
})

describe('memoRows', () => {
  it('adds a delivery up: lines, units and money', () => {
    const [row] = memoRows([memo({
      purchase_receives: [line({ id: 'a', received_qty: 2 }), line({ id: 'b', received_qty: 3 })],
    })])
    expect(row.items).toBe(2)
    expect(row.qty).toBe(5)
    expect(row.amount).toBe(5000)
  })

  /**
   * One lorry routinely settles lines on several orders. The memo therefore
   * has no single PO number, and pretending it does would print the wrong one
   * on two thirds of the rows.
   */
  it('lists every order the delivery settled part of, once each', () => {
    const [row] = memoRows([memo({
      purchase_receives: [
        line({ id: 'a', purchase: { si_no: 'PO-1' } }),
        line({ id: 'b', purchase: { si_no: 'PO-2' } }),
        line({ id: 'c', purchase: { si_no: 'PO-1' } }),
      ],
    })])
    expect(row.siNos).toEqual(['PO-1', 'PO-2'])
  })

  it('prices a line at its discounted cost when actual_dp was never written', () => {
    const [row] = memoRows([memo({
      purchase_receives: [line({ purchase_item: { qty: 5, actual_dp: 0, dp_price: 1200, discount_pct: 10 } })],
    })])
    expect(row.amount).toBe(2160)
  })

  it('reads a memo with no lines as an empty one, not a crash', () => {
    const [row] = memoRows([memo({ purchase_receives: null })])
    expect(row.items).toBe(0)
    expect(row.qty).toBe(0)
    expect(row.amount).toBe(0)
    expect(row.siNos).toEqual([])
  })

  /**
   * The figure the driver signed against, not today's. The line's
   * received_qty has moved on since, so recomputing it would print a
   * different number on a reprint of the same document.
   */
  it('keeps what was still owed after the delivery, as recorded', () => {
    const [row] = memoRows([memo({ purchase_receives: [line({ pending_after: 3 })] })])
    expect(row.lines[0].pendingAfter).toBe(3)
  })

  it('says nothing rather than guessing for receives recorded before it was kept', () => {
    const [row] = memoRows([memo({ purchase_receives: [line({ pending_after: null })] })])
    expect(row.lines[0].pendingAfter).toBeNull()
  })

  it('keeps a recorded zero, which means fully received', () => {
    const [row] = memoRows([memo({ purchase_receives: [line({ pending_after: 0 })] })])
    expect(row.lines[0].pendingAfter).toBe(0)
  })

  it('keeps the vehicle and the people, which is the point of a memo', () => {
    const [row] = memoRows([memo()])
    expect(row.vehicle).toBe('Dhaka Metro-Na 14-2231')
    expect(row.driverName).toBe('Kamal Hossain')
    expect(row.receiver).toBe('Abdul Karim')
    expect(row.receiverPhone).toBe('01700-000201')
  })
})

describe('daysBetween', () => {
  it('counts calendar days, whatever o’clock either happened', () => {
    expect(daysBetween('2026-11-04', '2026-11-24')).toBe(20)
    expect(daysBetween('2026-11-04T23:50:00', '2026-11-05T00:10:00')).toBe(1)
  })

  it('is zero for same-day delivery, not one', () => {
    expect(daysBetween('2026-11-24', '2026-11-24')).toBe(0)
  })

  it('never goes negative, and says nothing for a date it cannot read', () => {
    expect(daysBetween('2026-11-24', '2026-11-04')).toBe(0)
    expect(daysBetween('', '2026-11-24')).toBeNull()
    expect(daysBetween('2026-11-04', 'nonsense')).toBeNull()
  })
})

describe('waitBreakdown', () => {
  it('leaves a short wait in days', () => {
    expect(waitBreakdown(20)).toEqual({ months: 0, days: 20 })
  })

  it('splits a long one, because "65 days" has to be divided before it means anything', () => {
    expect(waitBreakdown(65)).toEqual({ months: 2, days: 5 })
    expect(waitBreakdown(60)).toEqual({ months: 2, days: 0 })
  })

  it('says nothing rather than zero when the wait is unknown', () => {
    expect(waitBreakdown(null)).toBeNull()
  })
})

describe('how long the supplier took', () => {
  it('is the order date to the delivery date, on every line', () => {
    const [row] = memoRows([memo({ date: '2026-11-24' })])
    expect(row.lines[0].orderDate).toBe('2026-11-04')
    expect(row.lines[0].waitedDays).toBe(20)
  })

  it('reaches the product view, which is where it is read', () => {
    const products = productRows(memoRows([memo({ date: '2026-11-24' })]))
    expect(products[0].waitedDays).toBe(20)
  })

  /**
   * Backfilled rows and odd data have no order date. A blank cell is honest;
   * "0 days" would read as same-day delivery.
   */
  it('is blank when the order has no date to count from', () => {
    const [row] = memoRows([memo({
      purchase_receives: [line({ purchase: { si_no: 'PO-1', date: null } })],
    })])
    expect(row.lines[0].waitedDays).toBeNull()
  })
})

describe('filterMemos', () => {
  const rows = memoRows([
    memo({ id: 'm-1', memo_no: 'RCV-1', supplier_name: 'Cane Co', vehicle_no: 'DM-11', purchase_receives: [line({ purchase_item: { product_name: 'Dolna', product_code: '111' }, purchase: { si_no: 'PO-1' } })] }),
    memo({ id: 'm-2', memo_no: 'RCV-2', supplier_name: 'Wood Ltd', vehicle_no: 'DM-22', purchase_receives: [line({ purchase_item: { product_name: 'Almari', product_code: '222' }, purchase: { si_no: 'PO-2' } })] }),
  ])

  it('matches the memo, the supplier, the vehicle, the order or a product on it', () => {
    expect(filterMemos(rows, { query: 'rcv-2' }).map(r => r.id)).toEqual(['m-2'])
    expect(filterMemos(rows, { query: 'cane' }).map(r => r.id)).toEqual(['m-1'])
    expect(filterMemos(rows, { query: 'dm-22' }).map(r => r.id)).toEqual(['m-2'])
    expect(filterMemos(rows, { query: 'po-1' }).map(r => r.id)).toEqual(['m-1'])
    expect(filterMemos(rows, { query: 'almari' }).map(r => r.id)).toEqual(['m-2'])
    expect(filterMemos(rows, { query: '111' }).map(r => r.id)).toEqual(['m-1'])
  })

  it('narrows to one supplier, and no filter means everything', () => {
    expect(filterMemos(rows, { supplier: 'Wood Ltd' }).map(r => r.id)).toEqual(['m-2'])
    expect(filterMemos(rows)).toHaveLength(2)
  })
})

describe('productRows', () => {
  const rows = memoRows([memo({
    purchase_receives: [
      line({ id: 'a', received_qty: 2, purchase_item: { product_name: 'Dolna', product_code: '111', actual_dp: 1000 } }),
      line({ id: 'b', received_qty: 1, purchase_item: { product_name: 'Almari', product_code: '222', actual_dp: 500 } }),
    ],
  })])

  it('unrolls a delivery into one row per product, keeping the memo on each', () => {
    const products = productRows(rows)
    expect(products.map(p => p.name)).toEqual(['Dolna', 'Almari'])
    expect(products.every(p => p.memoNo === 'RCV-2611-1001')).toBe(true)
    expect(products.every(p => p.date === '2026-11-24')).toBe(true)
  })

  it('narrows to the product searched for', () => {
    expect(productRows(rows, 'almari').map(p => p.code)).toEqual(['222'])
  })

  /**
   * Searching a memo number in the product view must show that delivery's
   * products rather than nothing - the number is not on any product row, so
   * matching only the rows would come back empty for a search that obviously
   * means something.
   */
  it('shows a memo’s products when the memo itself is searched for', () => {
    expect(productRows(rows, 'rcv-2611').map(p => p.code)).toEqual(['111', '222'])
  })
})

describe('totals', () => {
  const rows = memoRows([
    memo({ id: 'm-1', purchase_receives: [line({ received_qty: 2 })] }),
    memo({ id: 'm-2', purchase_receives: [line({ received_qty: 3 })] }),
  ])

  it('counts deliveries, units and money', () => {
    expect(memoTotals(rows)).toEqual({ memos: 2, qty: 5, amount: 5000 })
  })

  it('counts product rows separately, because one memo holds several', () => {
    expect(productTotals(productRows(rows))).toEqual({ products: 2, qty: 5, amount: 5000 })
  })

  it('is zeroes on an empty book', () => {
    expect(memoTotals([])).toEqual({ memos: 0, qty: 0, amount: 0 })
    expect(productTotals([])).toEqual({ products: 0, qty: 0, amount: 0 })
  })
})

describe('memoSuppliers', () => {
  it('lists each company once, in name order', () => {
    const rows = memoRows([
      memo({ id: 'm-1', supplier_name: 'Zed' }),
      memo({ id: 'm-2', supplier_name: 'Able' }),
      memo({ id: 'm-3', supplier_name: 'Zed' }),
    ])
    expect(memoSuppliers(rows)).toEqual(['Able', 'Zed'])
  })
})
