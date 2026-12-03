// ---------------------------------------------------------------------------
// What is still to come in, company by company.
//
// A purchase order line is "pending" for exactly as long as ordered exceeds
// received. That one subtraction is the whole page; everything else here is
// about presenting it the way somebody chasing a supplier actually thinks -
// by company, worst first, with how long they have been waiting.
//
// Kept out of the page because the page cannot be tested in this project
// (vitest runs without a DOM) and because the same arithmetic prints on the
// paper copy, where a second implementation would quietly disagree.
// ---------------------------------------------------------------------------

/** An order line as the purchases endpoint returns it. */
export interface PurchaseItemLike {
  id: string
  product_id?: string | null
  product_code?: string | null
  product_name?: string | null
  qty?: number | string | null
  received_qty?: number | string | null
  actual_dp?: number | string | null
  dp_price?: number | string | null
  discount_pct?: number | string | null
}

export interface PurchaseLike {
  id: string
  si_no?: string | null
  date?: string | null
  supplier_id?: string | null
  supplier_name?: string | null
  shipping_status?: string | null
  deleted_at?: string | null
  purchase_items?: PurchaseItemLike[] | null
}

export type PendingStatus = 'pending' | 'partial'

export interface PendingLine {
  /** The purchase_item id: what a receive memo line points at. */
  id: string
  purchaseId: string
  siNo: string
  date: string
  supplierId: string
  supplier: string
  productId: string | null
  code: string
  name: string
  ordered: number
  received: number
  pending: number
  unitCost: number
  value: number
  status: PendingStatus
  ageDays: number
  late: boolean
}

export interface PendingGroup {
  supplier: string
  supplierId: string
  lines: PendingLine[]
  orders: number
  products: number
  qty: number
  value: number
  lateCount: number
}

/**
 * How long a supplier may sit on an order before the page says so in red.
 *
 * Fifteen days is the design's number, not a law of nature - but it has to be
 * ONE number, used by the badge, by the group's warning and by the printout,
 * or the page says a line is late in one place and fine in another.
 */
export const LATE_DAYS = 15

const num = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/**
 * What one unit of this line actually cost.
 *
 * actual_dp is what the purchase form worked out, but it defaults to 0 and
 * older rows were saved without it. Falling back to the list price would
 * value pending goods above what is owed for them, so the discount is applied
 * here exactly as the backend's purchaseReceiveCost does it.
 */
export function unitCost(item: PurchaseItemLike): number {
  const actual = num(item.actual_dp)
  if (actual > 0) return actual
  const dp = num(item.dp_price)
  const discount = num(item.discount_pct)
  return dp > 0 ? dp * (1 - discount / 100) : 0
}

/** Whole days between an order date and today, never negative. */
export function ageInDays(date: string, today: Date = new Date()): number {
  const then = new Date(date)
  if (Number.isNaN(then.getTime())) return 0
  const start = Date.UTC(then.getFullYear(), then.getMonth(), then.getDate())
  const end = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.max(0, Math.round((end - start) / 86_400_000))
}

/**
 * Every line with something still outstanding.
 *
 * Cancelled and deleted orders are left out: nothing is owed on an order that
 * was called off, and listing one sends somebody to telephone a supplier
 * about goods nobody is waiting for.
 */
export function pendingLines(purchases: PurchaseLike[], today: Date = new Date()): PendingLine[] {
  const out: PendingLine[] = []

  for (const purchase of purchases || []) {
    if (purchase?.deleted_at) continue
    if (String(purchase?.shipping_status || '') === 'cancelled') continue

    const date = String(purchase.date || '')
    const age = ageInDays(date, today)

    for (const item of purchase.purchase_items || []) {
      const ordered = num(item.qty)
      const received = num(item.received_qty)
      const pending = Math.max(0, ordered - received)
      if (pending <= 0) continue

      const cost = unitCost(item)
      out.push({
        id: String(item.id),
        purchaseId: String(purchase.id),
        siNo: String(purchase.si_no || ''),
        date,
        supplierId: String(purchase.supplier_id || ''),
        supplier: String(purchase.supplier_name || ''),
        productId: item.product_id ? String(item.product_id) : null,
        code: String(item.product_code || ''),
        name: String(item.product_name || ''),
        ordered,
        received,
        pending,
        unitCost: cost,
        value: pending * cost,
        status: received > 0 ? 'partial' : 'pending',
        ageDays: age,
        late: age > LATE_DAYS,
      })
    }
  }

  return out
}

export interface PendingFilter {
  /** Matches SI number, supplier, product name or product code. */
  query?: string
  supplier?: string
  status?: 'all' | PendingStatus
}

export function filterPending(lines: PendingLine[], filter: PendingFilter = {}): PendingLine[] {
  const q = String(filter.query || '').trim().toLowerCase()
  const supplier = String(filter.supplier || '')
  const status = filter.status || 'all'

  return lines.filter(line => {
    if (supplier && line.supplier !== supplier) return false
    if (status !== 'all' && line.status !== status) return false
    if (!q) return true
    return (
      line.name.toLowerCase().includes(q) ||
      line.code.toLowerCase().includes(q) ||
      line.siNo.toLowerCase().includes(q) ||
      line.supplier.toLowerCase().includes(q)
    )
  })
}

/**
 * The lines gathered into the companies they are owed by.
 *
 * Worst first - most units outstanding, then most lines - because the page
 * exists to answer "who do I ring this morning", and a list in supplier-name
 * order answers a question nobody asked.
 */
export function groupBySupplier(lines: PendingLine[]): PendingGroup[] {
  const groups = new Map<string, PendingGroup>()

  for (const line of lines) {
    let group = groups.get(line.supplier)
    if (!group) {
      group = {
        supplier: line.supplier,
        supplierId: line.supplierId,
        lines: [],
        orders: 0,
        products: 0,
        qty: 0,
        value: 0,
        lateCount: 0,
      }
      groups.set(line.supplier, group)
    }
    group.lines.push(line)
    group.qty += line.pending
    group.value += line.value
    if (line.late) group.lateCount += 1
  }

  for (const group of groups.values()) {
    group.orders = new Set(group.lines.map(line => line.purchaseId)).size
    group.products = group.lines.length
    // Longest wait at the top of each company, for the same reason the
    // companies themselves are sorted: the oldest line is the one to ask about.
    group.lines.sort((a, b) => b.ageDays - a.ageDays || a.name.localeCompare(b.name))
  }

  return [...groups.values()].sort((a, b) => b.qty - a.qty || b.products - a.products)
}

export function pendingTotals(lines: PendingLine[]) {
  return {
    qty: lines.reduce((sum, line) => sum + line.pending, 0),
    value: lines.reduce((sum, line) => sum + line.value, 0),
    orders: new Set(lines.map(line => line.purchaseId)).size,
    suppliers: new Set(lines.map(line => line.supplier)).size,
    late: lines.filter(line => line.late).length,
  }
}

/** The suppliers that actually owe something, for the filter dropdown. */
export function pendingSuppliers(lines: PendingLine[]): string[] {
  return [...new Set(lines.map(line => line.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

/**
 * How many of each product are ordered and not yet in: the "Upcoming" figure
 * beside a product's stock on the New Purchase picker.
 *
 * Built from pendingLines so it is the same number the Pending Products page
 * lists - stock alone said 0 for goods already on two open orders, and the
 * owner ordered them a third time.
 */
export function upcomingByProduct(purchases: PurchaseLike[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const line of pendingLines(purchases)) {
    if (!line.productId) continue
    out[line.productId] = (out[line.productId] || 0) + line.pending
  }
  return out
}
