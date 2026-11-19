import { isCashCommission, isCreditedCommission, isReturn, type IncomeLike, type PaymentLike, type SupplierLike } from './supplierBook'
import { roundTaka } from './utils'

// ---------------------------------------------------------------------------
// Every movement between the business and its suppliers, in one list.
//
// Three things the owner thinks of as one kind of event are stored in two
// different tables: money paid out sits in supplier_payments, while commission
// received and goods sent back are both other_incomes rows told apart by
// whether a damage entry is attached.
//
// Asking the owner to look in two places to answer "what happened with this
// supplier last month" is asking them to do the join by hand. So it is done
// here, once, in a module that can be tested.
// ---------------------------------------------------------------------------

export type TxKind = 'payment' | 'commission' | 'return'

export interface SupplierTx {
  id: string
  /** Which table it came from, so an edit knows where to write back. */
  source: 'payment' | 'income'
  /** The row's own id in that table. */
  rowId: string
  kind: TxKind
  date: string
  supplierId: string
  supplierName: string
  amount: number
  note: string
  /** The account it moved through, blank when nothing moved. */
  account: string
  /** Only on commission: cut off the due rather than received as cash. */
  credited: boolean
}

const dayOf = (value: unknown) => String(value || '').slice(0, 10)

/**
 * The two tables as one list, newest first.
 *
 * A row whose supplier has been deleted still appears, with an empty name
 * rather than being dropped: the money moved, and a list that quietly omits it
 * would not add up to what the accounts say.
 */
export function supplierTransactions(input: {
  suppliers: SupplierLike[]
  payments: PaymentLike[]
  incomes?: IncomeLike[]
}): SupplierTx[] {
  const nameOf = new Map(
    input.suppliers.map(supplier => [String(supplier.id), supplier.company_name || supplier.name || ''])
  )
  const rows: SupplierTx[] = []

  for (const payment of input.payments) {
    const supplierId = String(payment.supplier_id || '')
    rows.push({
      id: `pay-${String(payment.id || '')}`,
      source: 'payment',
      rowId: String(payment.id || ''),
      kind: 'payment',
      date: dayOf(payment.date),
      supplierId,
      supplierName: nameOf.get(supplierId) || '',
      amount: roundTaka(payment.amount),
      note: String(payment.notes || ''),
      account: String(payment.account_name || ''),
      credited: false,
    })
  }

  for (const income of input.incomes || []) {
    const returned = isReturn(income)
    const credited = isCreditedCommission(income)
    // Anything else in other_incomes belongs to another part of the business -
    // loan profit, for one - and is not a movement with a supplier.
    if (!returned && !credited && !isCashCommission(income)) continue

    const supplierId = String(income.supplier_id || '')
    rows.push({
      id: `inc-${String(income.id || '')}`,
      source: 'income',
      rowId: String(income.id || ''),
      kind: returned ? 'return' : 'commission',
      date: dayOf(income.date),
      supplierId,
      supplierName: nameOf.get(supplierId) || '',
      amount: roundTaka(income.amount),
      note: String(income.notes || ''),
      account: String(income.account_name || ''),
      credited: returned ? false : credited,
    })
  }

  // Newest first, and ties broken by id so the order never changes between two
  // renders of the same data.
  return rows.sort((left, right) => right.date.localeCompare(left.date) || left.id.localeCompare(right.id))
}

export interface TxTotals {
  count: number
  payment: number
  /** Both kinds together, which is what the owner earned. */
  commission: number
  /** The part cut off a due. */
  commissionCredited: number
  /** The part that arrived as money. */
  commissionCash: number
  returns: number
}

/**
 * What a filtered list adds up to.
 *
 * Commission is reported three ways rather than one because the two kinds
 * answer different questions: the total is what the supplier gave, the cash
 * part is what reached an account, and the credited part is what came off a
 * due. A single figure would leave the owner unable to reconcile either.
 */
export function txTotals(rows: SupplierTx[]): TxTotals {
  const sum = (kept: SupplierTx[]) => roundTaka(kept.reduce((total, row) => total + row.amount, 0))
  const commission = rows.filter(row => row.kind === 'commission')

  return {
    count: rows.length,
    payment: sum(rows.filter(row => row.kind === 'payment')),
    commission: sum(commission),
    commissionCredited: sum(commission.filter(row => row.credited)),
    commissionCash: sum(commission.filter(row => !row.credited)),
    returns: sum(rows.filter(row => row.kind === 'return')),
  }
}

/** The month part of a stored date, compared as a string so no timezone shifts it. */
export const monthOf = (value: unknown) => String(value || '').slice(0, 7)

/** The same three figures, for one month only - what the page's cards show. */
export function txMonthTotals(rows: SupplierTx[], monthKey: string): TxTotals {
  return txTotals(rows.filter(row => monthOf(row.date) === monthKey))
}
