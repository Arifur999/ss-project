// ---------------------------------------------------------------------------
// Has it gone out yet?
//
// A sale line is delivered when as much has left the shop as was sold. The
// Sales Ledger asks that question twice - once per invoice, for the status
// column and the tabs, and once per line, for the product view - and the two
// answers have to agree, so both are decided here.
//
// delivered_qty on the line is a running total the server keeps, and
// sale_deliveries holds each separate hand-over. The deliveries win when there
// are any: they are the record of what actually happened, and the column is a
// summary of them that can lag behind.
// ---------------------------------------------------------------------------

export type DeliveryState = 'pending' | 'partial' | 'delivered'

export interface SaleItemLike {
  id?: string
  product_code?: string | null
  product_name?: string | null
  qty?: number | string | null
  delivered_qty?: number | string | null
  actual_price?: number | string | null
  total_amount?: number | string | null
  sale_deliveries?: Array<{ delivered_qty?: number | string | null }> | null
}

export interface SaleLike {
  id?: string
  invoice_no?: string | null
  date?: string | null
  customer_name?: string | null
  customer_phone?: string | null
  sale_items?: SaleItemLike[] | null
}

const num = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export function deliveredQty(item: SaleItemLike): number {
  const fromHistory = (item?.sale_deliveries || []).reduce((sum, row) => sum + num(row?.delivered_qty), 0)
  return fromHistory || num(item?.delivered_qty)
}

export function pendingQty(item: SaleItemLike): number {
  return Math.max(0, num(item?.qty) - deliveredQty(item))
}

/** One line: all of it gone, some of it, or none. */
export function itemDelivery(item: SaleItemLike): DeliveryState {
  const out = deliveredQty(item)
  if (out >= num(item?.qty) && num(item?.qty) > 0) return 'delivered'
  return out > 0 ? 'partial' : 'pending'
}

/**
 * One invoice.
 *
 * Nothing left to send is "delivered" even when the quantities were edited
 * afterwards, which is why this counts what is outstanding rather than
 * comparing totals.
 */
export function saleDelivery(sale: SaleLike): DeliveryState {
  const items = sale?.sale_items || []
  const pending = items.reduce((sum, item) => sum + pendingQty(item), 0)
  const delivered = items.reduce((sum, item) => sum + deliveredQty(item), 0)
  if (pending <= 0) return 'delivered'
  return delivered > 0 ? 'partial' : 'pending'
}

export interface SaleProductRow {
  id: string
  saleId: string
  invoiceNo: string
  date: string
  customer: string
  phone: string
  code: string
  name: string
  qty: number
  rate: number
  total: number
  delivery: DeliveryState
}

export interface SaleProductFilter {
  /** Matches invoice, customer, phone, product name or product code. */
  query?: string
  delivery?: 'all' | DeliveryState
}

/**
 * Every sold line, one row each - the Sales Ledger's product view.
 *
 * Filtered per LINE, not per invoice: an invoice where the bed has gone and
 * the wardrobe has not should show the bed under Delivered and the wardrobe
 * under Pending, which is the whole reason for looking product by product.
 */
export function saleProductRows(sales: SaleLike[], filter: SaleProductFilter = {}): SaleProductRow[] {
  const q = String(filter.query || '').trim().toLowerCase()
  const want = filter.delivery || 'all'
  const out: SaleProductRow[] = []

  for (const sale of sales || []) {
    const invoiceNo = String(sale?.invoice_no || '')
    const customer = String(sale?.customer_name || '')
    const phone = String(sale?.customer_phone || '')

    for (const item of sale?.sale_items || []) {
      const delivery = itemDelivery(item)
      if (want !== 'all' && delivery !== want) continue

      const code = String(item?.product_code || '')
      const name = String(item?.product_name || '')
      if (q && !(
        invoiceNo.toLowerCase().includes(q) ||
        customer.toLowerCase().includes(q) ||
        phone.toLowerCase().includes(q) ||
        name.toLowerCase().includes(q) ||
        code.toLowerCase().includes(q)
      )) continue

      const qty = num(item?.qty)
      const rate = num(item?.actual_price)
      out.push({
        id: String(item?.id || `${sale?.id || ''}-${code}-${name}`),
        saleId: String(sale?.id || ''),
        invoiceNo,
        date: String(sale?.date || ''),
        customer,
        phone,
        code,
        name,
        qty,
        rate,
        // The stored line total, since a discount may have been applied to the
        // line as a whole; rate x qty only when there is no stored figure.
        total: num(item?.total_amount) || rate * qty,
        delivery,
      })
    }
  }

  return out
}

export function saleProductTotals(rows: SaleProductRow[]) {
  return {
    lines: rows.length,
    qty: rows.reduce((sum, row) => sum + row.qty, 0),
    amount: rows.reduce((sum, row) => sum + row.total, 0),
  }
}
