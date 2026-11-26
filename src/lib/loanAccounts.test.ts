import { describe, expect, it } from 'vitest'
import {
  directionLabel, directionOf, filterAccounts, lenderTypeLabel, loanAccount, loanAccounts, loanRowKind, loanRowKindLabel, loanTotals, monthKey, readTx,
} from './loanAccounts'

const NOW = new Date('2026-11-26T10:00:00Z')

const lender = (over: Record<string, any> = {}) => ({
  id: 'l-1',
  name: 'Sonali Bank Ltd',
  lender_type: 'bank',
  phone: '01711-000000',
  direction: 'taken',
  loan_date: '2026-01-15',
  loan_amount: 500000,
  interest_rate: 12,
  monthly_amount: 12500,
  is_active: true,
  ...over,
})

const tx = (over: Record<string, any> = {}) => ({
  id: 't-1',
  date: '2026-11-05',
  lender_id: 'l-1',
  lender_name: 'Sonali Bank Ltd',
  transaction_type: 'payment',
  payment_category: 'principal',
  received_amount: 0,
  payment_amount: 10000,
  ...over,
})

describe('directionOf', () => {
  it('reads the stored direction, and defaults to taken', () => {
    expect(directionOf(lender({ direction: 'given' }))).toBe('given')
    expect(directionOf(lender({ direction: 'taken' }))).toBe('taken')
    expect(directionOf(lender({ direction: null }))).toBe('taken')
    expect(directionOf(lender({ direction: 'nonsense' }))).toBe('taken')
  })
})

describe('readTx', () => {
  /**
   * The same row means opposite things on two accounts. Reading it without
   * the direction is how a repayment came to be counted as fresh borrowing.
   */
  it('reads money in as borrowing on a loan taken', () => {
    const read = readTx(tx({ transaction_type: 'receive', received_amount: 50000, payment_amount: 0 }), 'taken')
    expect(read).toEqual({ lent: 50000, repaid: 0, profit: 0, amount: 50000 })
  })

  it('reads money out as repayment on a loan taken', () => {
    expect(readTx(tx({ payment_amount: 10000 }), 'taken').repaid).toBe(10000)
  })

  it('turns both round on a loan given', () => {
    expect(readTx(tx({ transaction_type: 'receive', received_amount: 50000 }), 'given').repaid).toBe(50000)
    expect(readTx(tx({ payment_amount: 10000 }), 'given').lent).toBe(10000)
  })

  /** Profit moves what is owed by nothing at all, whichever way it went. */
  it('keeps profit out of the principal either way', () => {
    const paid = readTx(tx({ payment_category: 'profit', payment_amount: 4000 }), 'taken')
    expect(paid).toEqual({ lent: 0, repaid: 0, profit: 4000, amount: 4000 })
    const got = readTx(tx({ payment_category: 'profit', transaction_type: 'receive', received_amount: 4000 }), 'given')
    expect(got.profit).toBe(4000)
    expect(got.repaid).toBe(0)
  })
})

describe('monthKey', () => {
  it('is the year and month of a stored date', () => {
    expect(monthKey('2026-11-05')).toBe('2026-11')
    expect(monthKey('2026-11-05T09:00:00Z')).toBe('2026-11')
  })

  it('is empty for a date it cannot read', () => {
    expect(monthKey('')).toBe('')
    expect(monthKey('not a date')).toBe('')
  })
})

describe('loanAccount', () => {
  it('counts repayments against the loan and leaves profit out of it', () => {
    const account = loanAccount(lender(), [
      tx({ id: 'a', payment_amount: 10000 }),
      tx({ id: 'b', payment_amount: 4000, payment_category: 'profit' }),
    ], NOW)

    expect(account.loanAmount).toBe(500000)
    expect(account.principalRepaid).toBe(10000)
    expect(account.outstanding).toBe(490000)
    expect(account.profit).toBe(4000)
  })

  it('grows the loan by anything borrowed after it started', () => {
    const account = loanAccount(lender(), [
      tx({ id: 'a', transaction_type: 'receive', received_amount: 100000, payment_amount: 0 }),
      tx({ id: 'b', payment_amount: 10000 }),
    ], NOW)
    expect(account.loanAmount).toBe(600000)
    expect(account.outstanding).toBe(590000)
  })

  /** A loan overpaid by a rounding taka is settled, not owed backwards. */
  it('never reports a negative outstanding', () => {
    const account = loanAccount(lender({ loan_amount: 10000 }), [tx({ payment_amount: 12000 })], NOW)
    expect(account.outstanding).toBe(0)
  })

  it('works out how far through the loan is', () => {
    expect(loanAccount(lender({ loan_amount: 100000 }), [tx({ payment_amount: 25000 })], NOW).percentDone).toBe(25)
  })

  it('does not divide by zero on an account with no loan amount', () => {
    expect(loanAccount(lender({ loan_amount: 0 }), [], NOW).percentDone).toBe(0)
  })

  it('counts this month’s instalment as paid once principal and profit cover it', () => {
    const account = loanAccount(lender({ monthly_amount: 12500 }), [
      tx({ id: 'a', date: '2026-11-05', payment_amount: 8500 }),
      tx({ id: 'b', date: '2026-11-05', payment_amount: 4000, payment_category: 'profit' }),
    ], NOW)
    expect(account.paidThisMonth).toBe(12500)
    expect(account.monthDone).toBe(true)
  })

  it('does not count last month toward this month', () => {
    const account = loanAccount(lender(), [tx({ date: '2026-10-05', payment_amount: 12500 })], NOW)
    expect(account.paidThisMonth).toBe(0)
    expect(account.monthDone).toBe(false)
  })

  /** Profit-only loans are common here, and nothing is "due" on them. */
  it('says nothing about the month when there is no instalment', () => {
    expect(loanAccount(lender({ monthly_amount: 0 }), [], NOW).monthDone).toBeNull()
  })

  it('matches transactions by name when they carry no lender id', () => {
    const account = loanAccount(lender(), [tx({ lender_id: null, lender_name: 'Sonali Bank Ltd' })], NOW)
    expect(account.transactions).toBe(1)
  })

  it('leaves another lender’s transactions alone', () => {
    const account = loanAccount(lender(), [tx({ lender_id: 'l-2', lender_name: 'Someone else' })], NOW)
    expect(account.transactions).toBe(0)
    expect(account.principalRepaid).toBe(0)
  })
})

describe('filterAccounts', () => {
  const accounts = loanAccounts([
    lender({ id: 'l-1', name: 'Sonali Bank Ltd', direction: 'taken', phone: '01711-111111' }),
    lender({ id: 'l-2', name: 'Karim', direction: 'given', phone: '01822-222222' }),
  ], [], NOW)

  it('narrows to loans taken or given', () => {
    expect(filterAccounts(accounts, '', 'taken').map(a => a.name)).toEqual(['Sonali Bank Ltd'])
    expect(filterAccounts(accounts, '', 'given').map(a => a.name)).toEqual(['Karim'])
    expect(filterAccounts(accounts, '', 'all')).toHaveLength(2)
  })

  it('searches name and phone', () => {
    expect(filterAccounts(accounts, 'karim').map(a => a.name)).toEqual(['Karim'])
    expect(filterAccounts(accounts, '01711').map(a => a.name)).toEqual(['Sonali Bank Ltd'])
  })
})

describe('loanTotals', () => {
  const accounts = loanAccounts([
    lender({ id: 'l-1', direction: 'taken', loan_amount: 500000, monthly_amount: 12500 }),
    lender({ id: 'l-2', name: 'Karim', direction: 'given', loan_amount: 120000, monthly_amount: 0 }),
  ], [
    tx({ id: 'a', lender_id: 'l-1', payment_amount: 100000 }),
    tx({ id: 'b', lender_id: 'l-1', payment_amount: 5000, payment_category: 'profit' }),
  ], NOW)

  /**
   * What the shop owes and what it is owed are not netted. A net figure is
   * true of nothing, and it hides a bank loan behind a friend's debt.
   */
  it('keeps loans taken apart from loans given', () => {
    const totals = loanTotals(accounts)
    expect(totals.outstanding).toBe(400000)
    expect(totals.given).toBe(120000)
    expect(totals.principalRepaid).toBe(100000)
    expect(totals.profit).toBe(5000)
  })

  it('counts only what is still unpaid this month', () => {
    // 12,500 due, 105,000 already paid this month, so nothing is left.
    expect(loanTotals(accounts).dueThisMonth).toBe(0)
  })

  it('counts the whole instalment when nothing has gone out this month', () => {
    const untouched = loanAccounts([lender({ monthly_amount: 12500 })], [], NOW)
    expect(loanTotals(untouched).dueThisMonth).toBe(12500)
  })

  it('is zeroes with no accounts at all', () => {
    const totals = loanTotals([])
    expect(totals.outstanding).toBe(0)
    expect(totals.dueThisMonth).toBe(0)
    expect(totals.given).toBe(0)
  })
})

describe('lenderTypeLabel', () => {
  it('names each kind of lender', () => {
    expect(lenderTypeLabel('bank')).toBe('Bank')
    expect(lenderTypeLabel('ngo')).toBe('NGO')
    expect(lenderTypeLabel('person')).toBe('Person')
    expect(lenderTypeLabel('boss')).toBe('Boss')
  })

  it('falls back to Person rather than printing a column value', () => {
    expect(lenderTypeLabel('')).toBe('Person')
    expect(lenderTypeLabel(null)).toBe('Person')
    expect(lenderTypeLabel('something new')).toBe('Person')
  })
})

describe('directionLabel', () => {
  it('says which way the money went, in the words the pages print', () => {
    expect(directionLabel('given')).toBe('Given (Pawna)')
    expect(directionLabel('taken')).toBe('Taken (Dena)')
    expect(directionLabel(null)).toBe('Taken (Dena)')
  })
})

describe('loanRowKind', () => {
  it('calls a profit row profit, whichever way the money went', () => {
    expect(loanRowKind(tx({ payment_category: 'profit' }), 'taken')).toBe('profit')
    expect(loanRowKind(tx({ payment_category: 'profit', transaction_type: 'receive' }), 'given')).toBe('profit')
  })

  /**
   * Fresh borrowing is not a payment. Summed with repayments it would report
   * a loan growing as though it were being settled.
   */
  it('calls money taken in on a loan taken "more"', () => {
    expect(loanRowKind(tx({ transaction_type: 'receive', received_amount: 50000 }), 'taken')).toBe('more')
  })

  it('calls money paid out on a loan taken a principal repayment', () => {
    expect(loanRowKind(tx({ payment_amount: 10000 }), 'taken')).toBe('principal')
  })

  it('turns both round on a loan given', () => {
    expect(loanRowKind(tx({ transaction_type: 'receive', received_amount: 50000 }), 'given')).toBe('principal')
    expect(loanRowKind(tx({ payment_amount: 10000 }), 'given')).toBe('more')
  })

  /** A list spanning several accounts has a different answer per row. */
  it('reads the direction off the row’s own lender when none is passed', () => {
    const row = { ...tx({ transaction_type: 'receive', received_amount: 50000 }), loan_lenders: { direction: 'given' } }
    expect(loanRowKind(row)).toBe('principal')
  })

  it('assumes a loan taken when the row carries no lender at all', () => {
    expect(loanRowKind(tx({ transaction_type: 'receive', received_amount: 50000 }))).toBe('more')
  })
})

describe('loanRowKindLabel', () => {
  it('says what happened, in the account’s own terms', () => {
    expect(loanRowKindLabel('profit')).toBe('Profit / Interest')
    expect(loanRowKindLabel('more', 'taken')).toBe('Took more loan')
    expect(loanRowKindLabel('more', 'given')).toBe('Gave more')
    expect(loanRowKindLabel('principal', 'taken')).toBe('Principal paid')
    expect(loanRowKindLabel('principal', 'given')).toBe('Money back')
  })
})
