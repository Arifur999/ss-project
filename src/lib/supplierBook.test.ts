import { describe, expect, it } from 'vitest'
import {
  isReturn,
  isSupplierCommission,
  supplierBook,
  supplierLedger,
  supplierRows,
  supplierTotals,
} from './supplierBook'

const sup = (over: Record<string, unknown> = {}) => ({ id: 'sup-a', name: 'Hatim Furniture', phone: '01711', ...over })
const bill = (over: Record<string, unknown> = {}) => ({
  supplier_id: 'sup-a', date: '2026-03-10', si_no: 'PO-1', paid_amount: 0,
  purchase_items: [{ total_amount: 100_000, sp_amount: 0 }], ...over,
})

describe('what counts as commission', () => {
  /**
   * The rule the whole module turns on, and the one that was wrong.
   *
   * Commission is never cash in hand: the supplier credits it to the account
   * the business holds with them. Whether an account was named when the row
   * was entered says nothing about that - and every commission in the database
   * carries one, because the old Others Income form demanded it.
   */
  it('counts a supplier commission whether or not an account was named', () => {
    expect(isSupplierCommission({ income_type: 'supplier', amount: 1, account_id: null })).toBe(true)
    expect(isSupplierCommission({ income_type: 'supplier', amount: 1, account_id: 'acc-1' })).toBe(true)
  })

  it('keeps a damage refund out of it', () => {
    // Goods sent back moves the account the same way, but it is not commission
    // and the Commission column must not include breakages.
    const refund = { income_type: 'supplier', amount: 1, account_id: null, damage_entry_id: 'dmg-1' }
    expect(isReturn(refund)).toBe(true)
    expect(isSupplierCommission(refund)).toBe(false)
  })

  it('ignores income that is not from a supplier at all', () => {
    // The Loan module books profit received as Other Income with type "other".
    expect(isSupplierCommission({ income_type: 'other', amount: 1, account_id: null })).toBe(false)
    expect(isSupplierCommission({ income_type: 'other', amount: 1, account_id: 'acc-1' })).toBe(false)
  })
})

describe('supplierRows', () => {
  it('owes the whole bill when nothing has been settled', () => {
    const [row] = supplierRows({ suppliers: [sup()], purchases: [bill()], payments: [] })
    expect(row.totalOrder).toBe(100_000)
    expect(row.subtotal).toBe(0)
    expect(row.balance).toBe(-100_000)
  })

  /**
   * The row has to add up by eye: opening plus subtotal less total order is the
   * balance beside it. A reader checking that by hand must find it true.
   */
  it('adds payment and commission into one subtotal that reconciles', () => {
    const [row] = supplierRows({
      suppliers: [sup()],
      purchases: [bill()],
      payments: [{ supplier_id: 'sup-a', amount: 60_000 }],
      incomes: [{ supplier_id: 'sup-a', income_type: 'supplier', amount: 12_000, account_id: null }],
    })
    expect(row.payment).toBe(60_000)
    expect(row.commission).toBe(12_000)
    expect(row.subtotal).toBe(72_000)
    expect(row.balance).toBe(-28_000)
    expect(row.opening + row.subtotal - row.totalOrder).toBe(row.balance)
  })

  /**
   * The owner's own example: owe them 50,000, they give 25,000 commission, so
   * 25,000 is still owed.
   */
  it('takes commission off what is owed', () => {
    const [row] = supplierRows({
      suppliers: [sup()],
      purchases: [bill({ purchase_items: [{ total_amount: 50_000, sp_amount: 0 }] })],
      payments: [],
      incomes: [{ supplier_id: 'sup-a', income_type: 'supplier', amount: 25_000, account_id: 'acc-1' }],
    })
    expect(row.balance).toBe(-25_000)
  })

  /**
   * The other half of the same example: they already hold 5,00,000 of yours and
   * give 20,000 commission, so they hold 5,20,000 - money that buys the next
   * load of goods.
   */
  it('adds commission to an advance already sitting with them', () => {
    const [row] = supplierRows({
      suppliers: [sup({ opening_due: 500_000, due_type: 'pawna' })],
      purchases: [],
      payments: [],
      incomes: [{ supplier_id: 'sup-a', income_type: 'supplier', amount: 20_000, account_id: 'acc-1' }],
    })
    expect(row.balance).toBe(520_000)
  })

  /**
   * The correction that matters most. Every commission in the database carries
   * an account, because the old form demanded one - so reading an account as
   * "this was cash, leave the due alone" left all of it out of the balances it
   * should have moved.
   */
  it('moves the account whether or not the row names one', () => {
    const withAccount = supplierRows({
      suppliers: [sup()], purchases: [bill()], payments: [],
      incomes: [{ supplier_id: 'sup-a', income_type: 'supplier', amount: 12_000, account_id: 'acc-1' }],
    })[0]
    const without = supplierRows({
      suppliers: [sup()], purchases: [bill()], payments: [],
      incomes: [{ supplier_id: 'sup-a', income_type: 'supplier', amount: 12_000, account_id: null }],
    })[0]
    expect(withAccount.balance).toBe(-88_000)
    expect(withAccount.balance).toBe(without.balance)
    expect(withAccount.commission).toBe(12_000)
  })

  it('counts money handed over on the bill itself as payment', () => {
    // The two channels do not overlap: entering a bill writes paid_amount and
    // no payment row, so counting only the rows misses the rest.
    const [row] = supplierRows({
      suppliers: [sup()],
      purchases: [bill({ paid_amount: 40_000 })],
      payments: [{ supplier_id: 'sup-a', amount: 10_000 }],
    })
    expect(row.payment).toBe(50_000)
    expect(row.balance).toBe(-50_000)
  })

  it('starts from the opening position, in both directions', () => {
    const owed = supplierRows({ suppliers: [sup({ opening_due: 20_000, due_type: 'dena' })], purchases: [], payments: [] })[0]
    const held = supplierRows({ suppliers: [sup({ opening_due: 20_000, due_type: 'pawna' })], purchases: [], payments: [] })[0]
    expect(owed.balance).toBe(-20_000)
    expect(held.balance).toBe(20_000)
  })

  it('keeps one supplier out of another supplier’s account', () => {
    const rows = supplierRows({
      suppliers: [sup(), sup({ id: 'sup-b', name: 'New Cane' })],
      purchases: [bill(), bill({ supplier_id: 'sup-b', si_no: 'PO-2' })],
      payments: [{ supplier_id: 'sup-b', amount: 100_000 }],
    })
    expect(rows[0].balance).toBe(-100_000)
    expect(rows[1].balance).toBe(0)
  })
})

describe('supplierTotals', () => {
  it('keeps what you owe and what they hold apart', () => {
    // Netting them would say a business that owes six suppliers and is owed by
    // one is the same as a business that owes nobody.
    const rows = supplierRows({
      suppliers: [sup(), sup({ id: 'sup-b' })],
      purchases: [bill()],
      payments: [{ supplier_id: 'sup-b', amount: 30_000 }],
    })
    const totals = supplierTotals(rows)
    expect(totals.owe).toBe(100_000)
    expect(totals.oweCount).toBe(1)
    expect(totals.advance).toBe(30_000)
    expect(totals.advanceCount).toBe(1)
  })

  it('counts a settled supplier on neither side', () => {
    const rows = supplierRows({ suppliers: [sup()], purchases: [], payments: [] })
    expect(supplierTotals(rows)).toEqual({ owe: 0, oweCount: 0, advance: 0, advanceCount: 0 })
  })
})

describe('supplierBook', () => {
  const incomes = [
    { id: 'i1', supplier_id: 'sup-a', income_type: 'supplier', amount: 12_000, account_id: null, date: '2026-03-20' },
    { id: 'i2', supplier_id: 'sup-a', income_type: 'supplier', amount: 5_000, account_id: 'acc-1', date: '2026-03-25' },
  ]

  it('opens with the opening balance, before anything else', () => {
    const book = supplierBook({ supplier: sup({ opening_due: 20_000, due_type: 'dena' }), purchases: [], payments: [] })
    expect(book[0].kind).toBe('opening')
    expect(book[0].after).toBe(-20_000)
  })

  /**
   * What makes the book checkable: the last balance in it has to be the same
   * number the Suppliers page shows for that supplier. If those two ever
   * disagree, one of them is lying and the owner has no way to tell which.
   */
  it('ends on the same balance the list shows', () => {
    const supplier = sup({ opening_due: 20_000, due_type: 'dena' })
    const purchases = [bill({ paid_amount: 30_000 })]
    const payments = [{ id: 'p1', supplier_id: 'sup-a', amount: 25_000, date: '2026-03-15' }]

    const book = supplierBook({ supplier, purchases, payments, incomes })
    const [row] = supplierRows({ suppliers: [supplier], purchases, payments, incomes })

    expect(book[book.length - 1].after).toBe(row.balance)
  })

  it('puts the bill and the money handed over on it as two lines', () => {
    // One act of ordering, one act of paying. A bill shown net of what was
    // paid on it would not match the invoice the supplier holds.
    const book = supplierBook({ supplier: sup(), purchases: [bill({ paid_amount: 30_000 })], payments: [] })
    const kinds = book.map(entry => entry.kind)
    expect(kinds).toEqual(['opening', 'bill', 'payment'])
    expect(book[1].plus).toBe(100_000)
    expect(book[2].minus).toBe(30_000)
  })

  /**
   * The bill carries the SP incentive that was taken off it.
   *
   * The old Suppliers page had a Special discount column of its own; the new
   * one does not, so without this the money would vanish from the screen: a
   * bill entered at 100,000 with a 2,000 incentive appears as 98,000 owed and
   * nothing anywhere would account for the difference.
   */
  it('carries the incentive taken off a bill, so the difference is accounted for', () => {
    const book = supplierBook({
      supplier: sup(),
      purchases: [bill({ purchase_items: [{ total_amount: 100_000, sp_amount: 2_000 }] })],
      payments: [],
    })
    const line = book.find(entry => entry.kind === 'bill')
    expect(line?.plus).toBe(98_000)
    expect(line?.discount).toBe(2_000)
  })

  it('takes commission off what you owe', () => {
    const book = supplierBook({ supplier: sup(), purchases: [bill()], payments: [], incomes: [incomes[0]] })
    const line = book.find(entry => entry.kind === 'commission')
    expect(line?.minus).toBe(12_000)
    expect(book[book.length - 1].after).toBe(-88_000)
  })

  it('does the same for a commission row that names an account', () => {
    const book = supplierBook({ supplier: sup(), purchases: [bill()], payments: [], incomes: [incomes[1]] })
    const line = book.find(entry => entry.kind === 'commission')
    expect(line?.minus).toBe(5_000)
    expect(book[book.length - 1].after).toBe(-95_000)
  })

  it('takes goods returned off what you owe, as their own kind', () => {
    const book = supplierBook({
      supplier: sup(), purchases: [bill()], payments: [],
      incomes: [{ id: 'r1', supplier_id: 'sup-a', income_type: 'supplier', amount: 9_000, account_id: null, damage_entry_id: 'd1', date: '2026-03-18' }],
    })
    const ret = book.find(entry => entry.kind === 'return')
    expect(ret?.minus).toBe(9_000)
    expect(book[book.length - 1].after).toBe(-91_000)
  })

  it('runs oldest first, whatever order the rows arrived in', () => {
    const book = supplierBook({
      supplier: sup(),
      purchases: [bill({ date: '2026-05-01', si_no: 'PO-9' })],
      payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 1_000, date: '2026-01-05' }],
    })
    const dates = book.slice(1).map(entry => entry.date)
    expect(dates).toEqual([...dates].sort())
  })

  it('shows another supplier nothing of this one', () => {
    const book = supplierBook({
      supplier: sup({ id: 'sup-b' }),
      purchases: [bill()],
      payments: [{ id: 'p1', supplier_id: 'sup-a', amount: 1_000, date: '2026-01-05' }],
      incomes,
    })
    expect(book).toHaveLength(1)
    expect(book[0].kind).toBe('opening')
  })
})

describe('supplierLedger', () => {
  const supplier = { id: 'sup-a', name: 'Hatim Furniture', opening_due: 20_000, due_type: 'dena' }
  const purchases = [
    bill({ date: '2026-02-10', si_no: 'PO-1', purchase_items: [{ total_amount: 100_000, sp_amount: 0 }] }),
    bill({ date: '2026-05-10', si_no: 'PO-2', purchase_items: [{ total_amount: 60_000, sp_amount: 0 }] }),
  ]
  const payments = [
    { id: 'p1', supplier_id: 'sup-a', amount: 30_000, date: '2026-02-20' },
    { id: 'p2', supplier_id: 'sup-a', amount: 40_000, date: '2026-05-20' },
  ]

  it('carries what happened before the range in as one line', () => {
    // Hiding the earlier lines instead would open the ledger at zero and make
    // every figure after it wrong.
    const led = supplierLedger({ supplier, purchases, payments, from: '2026-05-01', to: '2026-05-31' })
    expect(led.broughtForward).toBe(-90_000)
    expect(led.entries).toHaveLength(2)
  })

  /**
   * What makes the page checkable by hand: brought forward, plus the movement
   * shown, equals the closing balance printed under it.
   */
  it('closes on brought forward plus the movement inside the range', () => {
    const led = supplierLedger({ supplier, purchases, payments, from: '2026-05-01', to: '2026-05-31' })
    expect(led.totalPlus).toBe(60_000)
    expect(led.totalMinus).toBe(40_000)
    expect(led.closing).toBe(-110_000)
    expect(led.broughtForward - led.totalPlus + led.totalMinus).toBe(led.closing)
  })

  it('without dates is the whole book, opening and all', () => {
    const led = supplierLedger({ supplier, purchases, payments })
    const book = supplierBook({ supplier, purchases, payments })
    expect(led.broughtForward).toBe(-20_000)
    expect(led.entries).toHaveLength(book.length - 1)
    expect(led.closing).toBe(book[book.length - 1].after)
  })

  it('takes a from with no to as everything since', () => {
    const led = supplierLedger({ supplier, purchases, payments, from: '2026-05-01' })
    expect(led.entries).toHaveLength(2)
    expect(led.closing).toBe(-110_000)
  })

  it('takes a to with no from as everything up to it', () => {
    const led = supplierLedger({ supplier, purchases, payments, to: '2026-02-28' })
    expect(led.broughtForward).toBe(-20_000)
    expect(led.entries).toHaveLength(2)
    expect(led.closing).toBe(-90_000)
  })

  it('includes both ends of the range', () => {
    const led = supplierLedger({ supplier, purchases, payments, from: '2026-02-10', to: '2026-02-20' })
    expect(led.entries.map(entry => entry.date)).toEqual(['2026-02-10', '2026-02-20'])
  })

  it('reports a range with nothing in it as no movement, not as empty', () => {
    // The brought-forward still has to be right: the owner needs to see that
    // the account stood somewhere and nothing happened, not a blank page.
    const led = supplierLedger({ supplier, purchases, payments, from: '2026-03-01', to: '2026-03-31' })
    expect(led.entries).toHaveLength(0)
    expect(led.broughtForward).toBe(-90_000)
    expect(led.closing).toBe(-90_000)
  })

  it('shows one supplier nothing of another', () => {
    const led = supplierLedger({ supplier: { id: 'sup-b' }, purchases, payments })
    expect(led.entries).toHaveLength(0)
    expect(led.closing).toBe(0)
  })
})
