import { describe, expect, it } from 'vitest'
import {
  deliveredQty, itemDelivery, pendingQty, saleDelivery, saleProductRows, saleProductTotals,
} from './saleDelivery'

const item = (over: Record<string, any> = {}) => ({
  id: 'it-1',
  product_code: '101010',
  product_name: 'Dolna',
  qty: 2,
  delivered_qty: 0,
  actual_price: 6000,
  total_amount: 12000,
  ...over,
})

const sale = (over: Record<string, any> = {}) => ({
  id: 's-1',
  invoice_no: 'INV-2611-3597',
  date: '2026-11-18',
  customer_name: 'Abdul Malek',
  customer_phone: '01711-583920',
  sale_items: [item()],
  ...over,
})

describe('deliveredQty', () => {
  it('adds up the hand-overs that actually happened', () => {
    expect(deliveredQty(item({
      delivered_qty: 0,
      sale_deliveries: [{ delivered_qty: 1 }, { delivered_qty: 1 }],
    }))).toBe(2)
  })

  /**
   * The column is a summary the server keeps and can lag; the deliveries are
   * the record. When there are deliveries they win.
   */
  it('prefers the deliveries over the running total', () => {
    expect(deliveredQty(item({ delivered_qty: 5, sale_deliveries: [{ delivered_qty: 1 }] }))).toBe(1)
  })

  it('falls back to the column when nothing was recorded separately', () => {
    expect(deliveredQty(item({ delivered_qty: 2, sale_deliveries: [] }))).toBe(2)
    expect(deliveredQty(item({ delivered_qty: 2, sale_deliveries: null }))).toBe(2)
  })
})

describe('pendingQty', () => {
  it('is what has not gone out', () => {
    expect(pendingQty(item({ qty: 5, delivered_qty: 2 }))).toBe(3)
  })

  it('never goes negative when more went out than was sold', () => {
    expect(pendingQty(item({ qty: 2, delivered_qty: 5 }))).toBe(0)
  })
})

describe('itemDelivery', () => {
  it('reads one line three ways', () => {
    expect(itemDelivery(item({ qty: 2, delivered_qty: 0 }))).toBe('pending')
    expect(itemDelivery(item({ qty: 2, delivered_qty: 1 }))).toBe('partial')
    expect(itemDelivery(item({ qty: 2, delivered_qty: 2 }))).toBe('delivered')
  })

  it('does not call an empty line delivered', () => {
    expect(itemDelivery(item({ qty: 0, delivered_qty: 0 }))).toBe('pending')
  })
})

describe('saleDelivery', () => {
  it('is delivered only when nothing is left to send', () => {
    expect(saleDelivery(sale({
      sale_items: [item({ id: 'a', qty: 1, delivered_qty: 1 }), item({ id: 'b', qty: 1, delivered_qty: 1 })],
    }))).toBe('delivered')
  })

  it('is partial when some of it has gone', () => {
    expect(saleDelivery(sale({
      sale_items: [item({ id: 'a', qty: 1, delivered_qty: 1 }), item({ id: 'b', qty: 1, delivered_qty: 0 })],
    }))).toBe('partial')
  })

  it('is pending when none of it has', () => {
    expect(saleDelivery(sale())).toBe('pending')
  })

  it('reads an invoice with no lines as delivered, because nothing is owed', () => {
    expect(saleDelivery(sale({ sale_items: [] }))).toBe('delivered')
  })
})

describe('saleProductRows', () => {
  const sales = [
    sale({
      id: 's-1',
      invoice_no: 'INV-1',
      sale_items: [
        item({ id: 'a', product_name: 'Bed', product_code: '111', qty: 1, delivered_qty: 1 }),
        item({ id: 'b', product_name: 'Wardrobe', product_code: '222', qty: 1, delivered_qty: 0 }),
      ],
    }),
    sale({ id: 's-2', invoice_no: 'INV-2', customer_name: 'Rahim', sale_items: [item({ id: 'c', product_name: 'Chair', product_code: '333' })] }),
  ]

  it('gives one row per sold line, with the invoice on each', () => {
    const rows = saleProductRows(sales)
    expect(rows.map(r => r.name)).toEqual(['Bed', 'Wardrobe', 'Chair'])
    expect(rows[0].invoiceNo).toBe('INV-1')
    expect(rows[0].customer).toBe('Abdul Malek')
  })

  /**
   * The point of the product view: one invoice can be half delivered, and
   * filtering by invoice status would hide the half that is still waiting.
   */
  it('filters line by line, not invoice by invoice', () => {
    expect(saleProductRows(sales, { delivery: 'delivered' }).map(r => r.name)).toEqual(['Bed'])
    expect(saleProductRows(sales, { delivery: 'pending' }).map(r => r.name)).toEqual(['Wardrobe', 'Chair'])
  })

  it('searches invoice, customer, phone, product and code', () => {
    expect(saleProductRows(sales, { query: 'inv-2' }).map(r => r.name)).toEqual(['Chair'])
    expect(saleProductRows(sales, { query: 'rahim' }).map(r => r.name)).toEqual(['Chair'])
    expect(saleProductRows(sales, { query: '222' }).map(r => r.name)).toEqual(['Wardrobe'])
    expect(saleProductRows(sales, { query: 'wardrobe' }).map(r => r.name)).toEqual(['Wardrobe'])
    expect(saleProductRows(sales, { query: '583920' })).toHaveLength(3)
  })

  it('takes the stored line total, because a line can be discounted', () => {
    const [row] = saleProductRows([sale({ sale_items: [item({ qty: 2, actual_price: 6000, total_amount: 11000 })] })])
    expect(row.total).toBe(11000)
  })

  it('works out the total itself when the line has none', () => {
    const [row] = saleProductRows([sale({ sale_items: [item({ qty: 2, actual_price: 6000, total_amount: 0 })] })])
    expect(row.total).toBe(12000)
  })

  it('survives a sale with no lines', () => {
    expect(saleProductRows([sale({ sale_items: null })])).toEqual([])
    expect(saleProductRows([])).toEqual([])
  })
})

describe('saleProductTotals', () => {
  it('counts lines, units and money', () => {
    const rows = saleProductRows([sale({
      sale_items: [item({ id: 'a', qty: 2, total_amount: 12000 }), item({ id: 'b', qty: 1, total_amount: 5000 })],
    })])
    expect(saleProductTotals(rows)).toEqual({ lines: 2, qty: 3, amount: 17000 })
  })

  it('is zeroes on nothing', () => {
    expect(saleProductTotals([])).toEqual({ lines: 0, qty: 0, amount: 0 })
  })
})
