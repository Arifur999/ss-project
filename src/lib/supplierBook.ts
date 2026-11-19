import { paidOnPurchaseBills, purchaseItemDeposit, supplierBalance, supplierOpeningBalance } from './purchaseAmounts'
import { roundTaka } from './utils'

// ---------------------------------------------------------------------------
// Where each supplier's account stands, and how it got there.
//
// Two things live here: the one-line-per-supplier summary the Suppliers page
// lists, and the running book behind it - opening balance, then every bill,
// payment, commission and return with the balance after each one.
//
// Pure, like every money rule in this project, so the arithmetic can be tested
// without a page or a network.
//
// ---------------------------------------------------------------------------
// What commission is, and where it goes
// ---------------------------------------------------------------------------
// Commission from a supplier is never cash in hand. It is credited to the
// account the business holds WITH that supplier, and it always moves that
// account:
//
//   owe them 50,000, get 25,000 commission  ->  you now owe 25,000
//   hold 5,00,000 with them, get 20,000     ->  you now hold 5,20,000
//
// Either way the money is theirs to set against goods: the second case can be
// spent on the next purchase. So commission sits on the same side of the book
// as a payment, and nothing about it depends on whether an account was named
// when it was entered.
//
// That last point matters for the rows already in the database. The old Others
// Income form demanded an account on every entry, so every commission ever
// recorded carries one. Reading that as "this was cash, leave the due alone"
// left all of it out of the balances it should have moved.
// ---------------------------------------------------------------------------

export interface SupplierLike {
  id: string
  name?: string
  company_name?: string
  /** Who to ask for, which the book's header shows beside the phone. */
  person_name?: string
  phone?: string
  opening_due?: unknown
  due_type?: unknown
}

export interface PurchaseLike {
  supplier_id?: unknown
  paid_amount?: unknown
  date?: unknown
  si_no?: unknown
  purchase_items?: { total_amount?: unknown; sp_amount?: unknown }[]
}

export interface PaymentLike {
  id?: string
  supplier_id?: unknown
  amount?: unknown
  date?: unknown
  account_name?: unknown
  notes?: unknown
}

export interface IncomeLike {
  id?: string
  supplier_id?: unknown
  income_type?: unknown
  amount?: unknown
  date?: unknown
  account_id?: unknown
  account_name?: unknown
  notes?: unknown
  damage_entry_id?: unknown
}

/**
 * Commission from a supplier: always credited to the account held with them.
 *
 * A damage refund is excluded because it is goods going back, not commission -
 * it moves the same way but belongs in its own column.
 */
export const isSupplierCommission = (row: IncomeLike): boolean =>
  String(row.income_type || '') === 'supplier' && !row.damage_entry_id

/** Goods sent back. The Damage module writes these against the supplier. */
export const isReturn = (row: IncomeLike): boolean =>
  String(row.income_type || '') === 'supplier' && !!row.damage_entry_id

export interface SupplierRow {
  supplier: SupplierLike
  id: string
  name: string
  phone: string
  /** The opening position: positive means they hold your money. */
  opening: number
  /** What has been ordered and is owed on it, after discounts. */
  totalOrder: number
  /** Cash that reached them, on the bill and afterwards. */
  payment: number
  /** Every taka of commission earned from this supplier. */
  commission: number
  /** What the supplier has been settled: payment plus commission. */
  subtotal: number
  /** Negative: you owe them. Positive: your advance with them. */
  balance: number
}

/**
 * One line per supplier.
 *
 * The row adds up by eye and must: opening plus subtotal less total order is
 * the balance beside it, and subtotal is payment plus commission. A reader
 * checking that by hand has to find it true.
 */
export function supplierRows(input: {
  suppliers: SupplierLike[]
  purchases: PurchaseLike[]
  payments: PaymentLike[]
  incomes?: IncomeLike[]
}): SupplierRow[] {
  const incomes = input.incomes || []

  return input.suppliers.map(supplier => {
    const mine = (id: unknown) => String(id || '') === String(supplier.id)
    const purchases = input.purchases.filter(row => mine(row.supplier_id))
    const items = purchases.flatMap(row => row.purchase_items || [])
    const payments = input.payments.filter(row => mine(row.supplier_id))
    const earned = incomes.filter(row => mine(row.supplier_id) && isSupplierCommission(row))

    const totalOrder = items.reduce((sum, item) => sum + purchaseItemDeposit(item), 0)
    const payment = payments.reduce((sum, row) => sum + roundTaka(row.amount), 0) + paidOnPurchaseBills(purchases)
    const commission = earned.reduce((total, row) => total + roundTaka(row.amount), 0)

    return {
      supplier,
      id: String(supplier.id),
      name: supplier.company_name || supplier.name || '',
      phone: String(supplier.phone || ''),
      opening: supplierOpeningBalance(supplier),
      totalOrder,
      payment,
      commission,
      subtotal: roundTaka(payment + commission),
      balance: supplierBalance({
        supplier,
        items,
        payments,
        purchases,
        creditedCommission: earned,
      }),
    }
  })
}

export interface SupplierTotals {
  /** What you owe, as a positive figure, and how many suppliers it is spread over. */
  owe: number
  oweCount: number
  /** What suppliers hold of yours, positive, and over how many. */
  advance: number
  advanceCount: number
}

/**
 * The two headline figures, kept apart rather than netted.
 *
 * A single "net position" would hide the shape of it: owing six suppliers two
 * lakh while one holds two lakh of yours is not the same business as owing
 * nobody, and netting them to zero says it is.
 */
export function supplierTotals(rows: SupplierRow[]): SupplierTotals {
  const owing = rows.filter(row => row.balance < 0)
  const ahead = rows.filter(row => row.balance > 0)
  return {
    owe: roundTaka(owing.reduce((sum, row) => sum + Math.abs(row.balance), 0)),
    oweCount: owing.length,
    advance: roundTaka(ahead.reduce((sum, row) => sum + row.balance, 0)),
    advanceCount: ahead.length,
  }
}

export type BookKind = 'opening' | 'bill' | 'payment' | 'commission' | 'return'

export interface BookEntry {
  id: string
  kind: BookKind
  date: string
  /** What it was: an invoice number, an account, a note. */
  detail: string
  /** Added to what you owe. */
  plus: number
  /** Taken off what you owe. */
  minus: number
  /** The balance after this line. Negative: you owe. */
  after: number
  /**
   * Only on a bill: the SP incentive already taken off it.
   *
   * `plus` is what the supplier is owed, which is the bill less this. The
   * figure is carried anyway so the book can say where the difference went -
   * otherwise a bill entered at 100,000 with a 2,000 incentive shows up as
   * 98,000 and nothing on the page accounts for the missing 2,000.
   */
  discount?: number
}

/** The day part of a stored date, compared as a string so no timezone shifts it. */
const dayOf = (value: unknown) => String(value || '').slice(0, 10)

/**
 * One supplier's account, line by line, oldest first.
 *
 * Opening first, then everything in date order, each line carrying the balance
 * after it - which is what makes the book checkable: the last `after` has to
 * equal the balance the Suppliers page shows for them, and a test says so.
 *
 * Cash commission appears in the book but moves nothing: it is money the
 * supplier paid you, not money off the bill, so its plus and minus are both
 * zero and the balance carries straight through. Leaving it out altogether
 * would be worse - the owner would look for it and not find it.
 */
export function supplierBook(input: {
  supplier: SupplierLike
  purchases: PurchaseLike[]
  payments: PaymentLike[]
  incomes?: IncomeLike[]
}): BookEntry[] {
  const mine = (id: unknown) => String(id || '') === String(input.supplier.id)
  const opening = supplierOpeningBalance(input.supplier)

  const moves: Omit<BookEntry, 'after'>[] = []

  for (const purchase of input.purchases.filter(row => mine(row.supplier_id))) {
    const items = purchase.purchase_items || []
    const owed = items.reduce((sum, item) => sum + purchaseItemDeposit(item), 0)
    const discount = roundTaka(items.reduce((sum, item) => sum + roundTaka(item.sp_amount), 0))
    if (owed > 0) {
      moves.push({
        id: `bill-${String(purchase.si_no || '')}-${dayOf(purchase.date)}`,
        kind: 'bill',
        date: dayOf(purchase.date),
        detail: String(purchase.si_no || ''),
        plus: owed,
        minus: 0,
        discount,
      })
    }
    // What was handed over when the bill was entered. A separate line because
    // it is a separate act, and because a bill shown net of it would not match
    // the invoice the supplier holds.
    const onBill = paidOnPurchaseBills([purchase])
    if (onBill > 0) {
      moves.push({
        id: `billpay-${String(purchase.si_no || '')}-${dayOf(purchase.date)}`,
        kind: 'payment',
        date: dayOf(purchase.date),
        detail: String(purchase.si_no || ''),
        plus: 0,
        minus: onBill,
      })
    }
  }

  for (const payment of input.payments.filter(row => mine(row.supplier_id))) {
    moves.push({
      id: `pay-${String(payment.id || '')}`,
      kind: 'payment',
      date: dayOf(payment.date),
      detail: String(payment.account_name || payment.notes || ''),
      plus: 0,
      minus: roundTaka(payment.amount),
    })
  }

  for (const income of (input.incomes || []).filter(row => mine(row.supplier_id))) {
    const amount = roundTaka(income.amount)
    if (isReturn(income)) {
      moves.push({
        id: `ret-${String(income.id || '')}`,
        kind: 'return',
        date: dayOf(income.date),
        detail: String(income.notes || ''),
        plus: 0,
        minus: amount,
      })
      continue
    }
    if (!isSupplierCommission(income)) continue
    moves.push({
      id: `comm-${String(income.id || '')}`,
      kind: 'commission',
      date: dayOf(income.date),
      detail: String(income.account_name || income.notes || ''),
      plus: 0,
      // Always off what is owed. Commission is credited to the account held
      // with the supplier, whichever way that account happens to be standing.
      minus: amount,
    })
  }

  moves.sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id))

  let running = opening
  const book: BookEntry[] = [{
    id: 'opening',
    kind: 'opening',
    date: '',
    detail: '',
    plus: 0,
    minus: 0,
    after: opening,
  }]

  for (const move of moves) {
    running = roundTaka(running - move.plus + move.minus)
    book.push({ ...move, after: running })
  }

  return book
}

export interface SupplierLedger {
  /** Where the account stood the day before the range opened. */
  broughtForward: number
  /** The lines inside the range, with their running balance from the book. */
  entries: BookEntry[]
  /** Bills inside the range. */
  totalPlus: number
  /** Payments, commission and returns inside the range. */
  totalMinus: number
  /** Where the account stands at the end of the range. */
  closing: number
}

/**
 * One supplier's account over a stretch of dates.
 *
 * The same book, sliced - and the slice is the whole point. A ledger that
 * simply hid the earlier lines would open at a balance of zero and every
 * figure after it would be wrong, so what happened before the range is carried
 * in as one "brought forward" line. That line plus the movement inside the
 * range equals the closing balance, which is what makes the page checkable.
 *
 * An empty `from` means from the beginning, and an empty `to` means up to now,
 * so the unfiltered ledger is the whole book with a brought-forward of the
 * opening balance.
 */
export function supplierLedger(input: {
  supplier: SupplierLike
  purchases: PurchaseLike[]
  payments: PaymentLike[]
  incomes?: IncomeLike[]
  from?: string
  to?: string
}): SupplierLedger {
  const book = supplierBook(input)
  const from = String(input.from || '')
  const to = String(input.to || '')

  // The opening line carries no date, so it belongs to whatever comes before
  // the range rather than inside it.
  const before = (entry: BookEntry) => entry.kind === 'opening' || (!!from && entry.date < from)
  const inside = (entry: BookEntry) =>
    entry.kind !== 'opening' && (!from || entry.date >= from) && (!to || entry.date <= to)

  const earlier = book.filter(before)
  const entries = book.filter(inside)

  // Read off the running balance of the last line before the range rather than
  // re-added from its parts: the book has already done that arithmetic, and two
  // routes to one number is two chances to disagree.
  const broughtForward = earlier.length > 0 ? earlier[earlier.length - 1].after : 0

  const totalPlus = roundTaka(entries.reduce((sum, entry) => sum + entry.plus, 0))
  const totalMinus = roundTaka(entries.reduce((sum, entry) => sum + entry.minus, 0))

  return {
    broughtForward,
    entries,
    totalPlus,
    totalMinus,
    closing: roundTaka(broughtForward - totalPlus + totalMinus),
  }
}
