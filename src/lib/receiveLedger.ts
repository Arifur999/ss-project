// ---------------------------------------------------------------------------
// The book of deliveries.
//
// Two ways of reading the same rows, because two different questions get asked
// of them: "what came in on Tuesday" (memo by memo) and "when did these chairs
// arrive" (product by product). Neither is a summary of the other - the second
// is the first unrolled - so both are built here from one shape.
// ---------------------------------------------------------------------------

export interface MemoItemLike {
  id: string
  received_qty?: number | string | null
  /** What was still owed on the order line after this delivery, as signed. */
  pending_after?: number | string | null
  purchase_item?: {
    product_code?: string | null
    product_name?: string | null
    qty?: number | string | null
    received_qty?: number | string | null
    actual_dp?: number | string | null
    dp_price?: number | string | null
    discount_pct?: number | string | null
  } | null
  purchase?: { id?: string | null; si_no?: string | null; date?: string | null } | null
}

export interface MemoLike {
  id: string
  memo_no?: string | null
  date?: string | null
  supplier_name?: string | null
  vehicle_no?: string | null
  driver_name?: string | null
  driver_phone?: string | null
  receiver_name?: string | null
  receiver_phone?: string | null
  notes?: string | null
  purchase_receives?: MemoItemLike[] | null
}

export interface MemoLine {
  id: string
  code: string
  name: string
  siNo: string
  ordered: number
  qty: number
  unitCost: number
  value: number
  /**
   * What was still owed on the order line after this delivery.
   *
   * null for receives recorded before the column existed. The sheet leaves
   * the cell blank rather than recomputing it: the line's received_qty has
   * moved on since, so a recomputed figure would be today's balance printed
   * on a document somebody signed last month.
   */
  pendingAfter: number | null
  /** When the order these goods settle was placed. */
  orderDate: string
  /**
   * How long the supplier took: order date to delivery date.
   *
   * null when the order has no date to count from - better a blank cell than
   * a confident "0 days" that means "we do not know".
   */
  waitedDays: number | null
}

export interface MemoRow {
  id: string
  memoNo: string
  date: string
  supplier: string
  /** Every order this delivery settled part of - a lorry can carry three. */
  siNos: string[]
  vehicle: string
  driverName: string
  driverPhone: string
  receiver: string
  receiverPhone: string
  notes: string
  items: number
  qty: number
  amount: number
  lines: MemoLine[]
}

export interface ProductRow extends MemoLine {
  memoId: string
  memoNo: string
  date: string
  supplier: string
  receiver: string
}

const num = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/**
 * What one unit cost, as the line was priced when it was ordered.
 *
 * Same rule as pendingProducts.unitCost, and for the same reason: actual_dp
 * defaults to 0, and the list price would overstate what the delivery was
 * worth.
 */
function lineCost(item: MemoItemLike['purchase_item']): number {
  const actual = num(item?.actual_dp)
  if (actual > 0) return actual
  const dp = num(item?.dp_price)
  const discount = num(item?.discount_pct)
  return dp > 0 ? dp * (1 - discount / 100) : 0
}

/**
 * Whole days from one date to another, or null if either cannot be read.
 *
 * Compared as calendar days, not as a span of hours: goods ordered on Monday
 * and delivered on Tuesday took one day, whatever o'clock either happened.
 */
export function daysBetween(from: string, to: string): number | null {
  const start = new Date(from)
  const end = new Date(to)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null
  const a = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())
  const b = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate())
  return Math.max(0, Math.round((b - a) / 86_400_000))
}

/**
 * A wait in the words a person uses for it.
 *
 * Under a month, days alone; over it, months and the remainder - "2 months 5
 * days" is read at a glance where "65 days" has to be divided first.
 */
export function waitBreakdown(days: number | null): { months: number; days: number } | null {
  if (days === null || !Number.isFinite(days)) return null
  const whole = Math.max(0, Math.round(days))
  return { months: Math.floor(whole / 30), days: whole % 30 }
}

export function memoRows(memos: MemoLike[]): MemoRow[] {
  return (memos || []).map(memo => {
    const memoDate = String(memo.date || '')
    const lines: MemoLine[] = (memo.purchase_receives || []).map(entry => {
      const qty = num(entry.received_qty)
      const cost = lineCost(entry.purchase_item)
      const orderDate = String(entry.purchase?.date || '')
      return {
        id: String(entry.id),
        code: String(entry.purchase_item?.product_code || ''),
        name: String(entry.purchase_item?.product_name || ''),
        siNo: String(entry.purchase?.si_no || ''),
        ordered: num(entry.purchase_item?.qty),
        qty,
        unitCost: cost,
        value: qty * cost,
        pendingAfter: entry.pending_after == null || entry.pending_after === ''
          ? null
          : num(entry.pending_after),
        orderDate,
        waitedDays: orderDate && memoDate ? daysBetween(orderDate, memoDate) : null,
      }
    })

    return {
      id: String(memo.id),
      memoNo: String(memo.memo_no || ''),
      date: String(memo.date || ''),
      supplier: String(memo.supplier_name || ''),
      siNos: [...new Set(lines.map(line => line.siNo).filter(Boolean))],
      vehicle: String(memo.vehicle_no || ''),
      driverName: String(memo.driver_name || ''),
      driverPhone: String(memo.driver_phone || ''),
      receiver: String(memo.receiver_name || ''),
      receiverPhone: String(memo.receiver_phone || ''),
      notes: String(memo.notes || ''),
      items: lines.length,
      qty: lines.reduce((sum, line) => sum + line.qty, 0),
      amount: lines.reduce((sum, line) => sum + line.value, 0),
      lines,
    }
  })
}

export interface MemoFilter {
  /** Matches memo number, order number, supplier or any product on it. */
  query?: string
  supplier?: string
}

export function filterMemos(rows: MemoRow[], filter: MemoFilter = {}): MemoRow[] {
  const q = String(filter.query || '').trim().toLowerCase()
  const supplier = String(filter.supplier || '')

  return rows.filter(row => {
    if (supplier && row.supplier !== supplier) return false
    if (!q) return true
    return (
      row.memoNo.toLowerCase().includes(q) ||
      row.supplier.toLowerCase().includes(q) ||
      row.vehicle.toLowerCase().includes(q) ||
      row.receiver.toLowerCase().includes(q) ||
      row.siNos.some(si => si.toLowerCase().includes(q)) ||
      row.lines.some(line => line.name.toLowerCase().includes(q) || line.code.toLowerCase().includes(q))
    )
  })
}

/**
 * The same deliveries, one row per product.
 *
 * A memo's own search terms still match here: searching a memo number in the
 * product view should show that memo's products rather than nothing, which is
 * why the filtering happens on memos first and is unrolled afterwards.
 */
export function productRows(rows: MemoRow[], query = ''): ProductRow[] {
  const q = String(query || '').trim().toLowerCase()

  const out: ProductRow[] = []
  for (const row of rows) {
    const memoMatches = !q || row.memoNo.toLowerCase().includes(q) || row.supplier.toLowerCase().includes(q)
    for (const line of row.lines) {
      const lineMatches = !q || line.name.toLowerCase().includes(q) || line.code.toLowerCase().includes(q) || line.siNo.toLowerCase().includes(q)
      if (!memoMatches && !lineMatches) continue
      out.push({
        ...line,
        memoId: row.id,
        memoNo: row.memoNo,
        date: row.date,
        supplier: row.supplier,
        receiver: row.receiver,
      })
    }
  }
  return out
}

export function memoTotals(rows: MemoRow[]) {
  return {
    memos: rows.length,
    qty: rows.reduce((sum, row) => sum + row.qty, 0),
    amount: rows.reduce((sum, row) => sum + row.amount, 0),
  }
}

export function productTotals(rows: ProductRow[]) {
  return {
    products: rows.length,
    qty: rows.reduce((sum, row) => sum + row.qty, 0),
    amount: rows.reduce((sum, row) => sum + row.value, 0),
  }
}

/** The companies that have actually delivered, for the filter dropdown. */
export function memoSuppliers(rows: MemoRow[]): string[] {
  return [...new Set(rows.map(row => row.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b))
}
