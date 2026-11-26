// ---------------------------------------------------------------------------
// A loan account, as the Loan Management pages read it.
//
// The old pages reported a running balance - dena or pawna - which answers
// "where does this stand" and not the questions a shop opens the page with:
// how much of the loan is left, how much principal I have paid back, what the
// profit has cost me, and whether this month's instalment has gone out.
//
// Those four come from two places that must be read together: the account's
// terms (amount, instalment) and its transactions (what moved, and whether it
// was principal or profit). So the reading happens once, here, under test.
// ---------------------------------------------------------------------------

export type LoanDirection = 'taken' | 'given'

export interface LenderLike {
  id?: string
  name?: string | null
  lender_type?: string | null
  phone?: string | null
  address?: string | null
  direction?: string | null
  loan_date?: string | null
  loan_amount?: number | string | null
  interest_rate?: number | string | null
  monthly_amount?: number | string | null
  opening_balance?: number | string | null
  is_active?: boolean | null
}

export interface LoanTxLike {
  id?: string
  date?: string | null
  lender_id?: string | null
  lender_name?: string | null
  transaction_type?: string | null
  payment_category?: string | null
  received_amount?: number | string | null
  payment_amount?: number | string | null
}

const num = (value: unknown): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export function directionOf(lender: LenderLike): LoanDirection {
  return String(lender?.direction || '') === 'given' ? 'given' : 'taken'
}

/**
 * What one transaction did to a loan, read in the account's own direction.
 *
 * On a loan TAKEN, money coming in is more borrowing and money going out is
 * repayment. On a loan GIVEN it is the other way round - so the same row means
 * opposite things on two accounts, and reading it without the direction is how
 * a repayment came to be counted as fresh borrowing.
 */
export function readTx(tx: LoanTxLike, direction: LoanDirection) {
  const received = num(tx?.received_amount)
  const paid = num(tx?.payment_amount)
  const isProfit = String(tx?.payment_category || 'principal') === 'profit'
  const type = String(tx?.transaction_type || (received > 0 ? 'receive' : 'payment'))
  const amount = type === 'receive' ? received : paid

  if (isProfit) {
    return { lent: 0, repaid: 0, profit: amount, amount }
  }

  // Taken: a receipt grows the loan, a payment shrinks it. Given: reversed.
  const grows = direction === 'taken' ? type === 'receive' : type === 'payment'
  return { lent: grows ? amount : 0, repaid: grows ? 0 : amount, profit: 0, amount }
}

export interface LoanAccount {
  id: string
  name: string
  type: string
  phone: string
  address: string
  direction: LoanDirection
  loanDate: string
  /** The original loan, plus anything borrowed since. */
  loanAmount: number
  principalRepaid: number
  outstanding: number
  profit: number
  monthly: number
  rate: number
  isActive: boolean
  transactions: number
  /** Principal repaid as a share of the loan, 0-100. */
  percentDone: number
  /** Principal plus profit paid toward this account during the given month. */
  paidThisMonth: number
  /** Whether the instalment for that month is covered. Null when there is none. */
  monthDone: boolean | null
}

/** YYYY-MM for a date string, or '' when it cannot be read. */
export function monthKey(date: string): string {
  const value = String(date || '')
  if (/^\d{4}-\d{2}/.test(value)) return value.slice(0, 7)
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`
}

function txBelongsTo(tx: LoanTxLike, lender: LenderLike): boolean {
  if (tx?.lender_id && lender?.id) return String(tx.lender_id) === String(lender.id)
  return String(tx?.lender_name || '') === String(lender?.name || '')
}

/**
 * One account, read against its transactions.
 *
 * The loan grows by anything borrowed after it started, so outstanding is
 * (amount + later borrowing) - principal repaid, never below zero: a loan
 * overpaid by a rounding taka is settled, not owed backwards.
 */
export function loanAccount(lender: LenderLike, txs: LoanTxLike[], now: Date = new Date()): LoanAccount {
  const direction = directionOf(lender)
  const mine = (txs || []).filter(tx => txBelongsTo(tx, lender))
  const thisMonth = monthKey(now.toISOString())

  let lent = 0
  let repaid = 0
  let profit = 0
  let paidThisMonth = 0

  for (const tx of mine) {
    const read = readTx(tx, direction)
    lent += read.lent
    repaid += read.repaid
    profit += read.profit
    if (monthKey(String(tx?.date || '')) === thisMonth) {
      // What went toward the loan this month: repayment and profit both
      // count, because an instalment usually carries the two together.
      paidThisMonth += read.repaid + read.profit
    }
  }

  const loanAmount = num(lender?.loan_amount) + lent
  const outstanding = Math.max(0, loanAmount - repaid)
  const monthly = num(lender?.monthly_amount)

  return {
    id: String(lender?.id || ''),
    name: String(lender?.name || ''),
    type: String(lender?.lender_type || 'person'),
    phone: String(lender?.phone || ''),
    address: String(lender?.address || ''),
    direction,
    loanDate: String(lender?.loan_date || ''),
    loanAmount,
    principalRepaid: repaid,
    outstanding,
    profit,
    monthly,
    rate: num(lender?.interest_rate),
    isActive: lender?.is_active !== false,
    transactions: mine.length,
    percentDone: loanAmount > 0 ? Math.min(100, (repaid / loanAmount) * 100) : 0,
    paidThisMonth,
    monthDone: monthly > 0 ? paidThisMonth >= monthly : null,
  }
}

export function loanAccounts(lenders: LenderLike[], txs: LoanTxLike[], now: Date = new Date()): LoanAccount[] {
  return (lenders || []).map(lender => loanAccount(lender, txs, now))
}

export type LoanTab = 'all' | 'taken' | 'given'

export function filterAccounts(accounts: LoanAccount[], query = '', tab: LoanTab = 'all'): LoanAccount[] {
  const q = String(query || '').trim().toLowerCase()
  return accounts.filter(account => {
    if (tab !== 'all' && account.direction !== tab) return false
    if (!q) return true
    return account.name.toLowerCase().includes(q) || account.phone.toLowerCase().includes(q)
  })
}

/**
 * The five figures across the top of the dashboard.
 *
 * Loans taken and loans given are kept apart on purpose: netting what the shop
 * owes against what it is owed produces a number that is true of nothing, and
 * hides a bank loan behind a friend's debt.
 */
export function loanTotals(accounts: LoanAccount[]) {
  const taken = accounts.filter(account => account.direction === 'taken')
  const given = accounts.filter(account => account.direction === 'given')
  const sum = (list: LoanAccount[], pick: (a: LoanAccount) => number) =>
    list.reduce((total, account) => total + pick(account), 0)

  return {
    outstanding: sum(taken, a => a.outstanding),
    principalRepaid: sum(taken, a => a.principalRepaid),
    profit: sum(taken, a => a.profit),
    // Only what is still unpaid this month, and only where an instalment is set.
    dueThisMonth: sum(taken, a => (a.monthly > 0 ? Math.max(0, a.monthly - a.paidThisMonth) : 0)),
    given: sum(given, a => a.outstanding),
    takenCount: taken.length,
    givenCount: given.length,
  }
}

/** The kind of lender, in words rather than the stored value. */
export function lenderTypeLabel(type: string | null | undefined): string {
  switch (String(type || '').toLowerCase()) {
    case 'bank': return 'Bank'
    case 'ngo': return 'NGO'
    case 'boss': return 'Boss'
    case 'person': return 'Person'
    default: return 'Person'
  }
}

/** Which way the money went, in the words the pages print. */
export function directionLabel(direction: string | null | undefined): string {
  return String(direction || '') === 'given' ? 'Given (Pawna)' : 'Taken (Dena)'
}

export type LoanRowKind = 'principal' | 'profit' | 'more'

/**
 * What one transaction row IS, in the words the pages use for it.
 *
 * "more" is fresh borrowing, which is not a payment at all: summing it with
 * repayments would report a loan growing as though it were being settled. It
 * depends on the account's direction, so the row's own lender is read when no
 * direction is passed - a list that spans several accounts has a different
 * answer per row.
 */
export function loanRowKind(tx: LoanTxLike & { loan_lenders?: LenderLike | null }, direction?: LoanDirection): LoanRowKind {
  if (String(tx?.payment_category || 'principal') === 'profit') return 'profit'
  const dir = direction || directionOf(tx?.loan_lenders || {})
  return readTx(tx, dir).lent > 0 ? 'more' : 'principal'
}

/** The row kind, spelled for the column that prints it. */
export function loanRowKindLabel(kind: LoanRowKind, direction: LoanDirection = 'taken'): string {
  if (kind === 'profit') return 'Profit / Interest'
  if (kind === 'more') return direction === 'given' ? 'Gave more' : 'Took more loan'
  return direction === 'given' ? 'Money back' : 'Principal paid'
}
