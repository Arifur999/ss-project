import { describe, expect, it } from 'vitest'
import {
  isCashCommission,
  isCreditedCommission,
  isReturn,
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

describe('telling the three kinds of supplier income apart', () => {
  /**
   * The distinction the whole module turns on. Commission cut off a due and
   * commission paid in cash are not the same money: the first settles the bill,
   * the second lands in an account and leaves the bill where it was.
   */
  it('reads no account as cut from the due', () => {
    expect(isCreditedCommission({ income_type: 'supplier', amount: 1, account_id: null })).toBe(true)
    expect(isCreditedCommission({ income_type: 'supplier', amount: 1, account_id: 'acc-1' })).toBe(false)
  })

  it('reads an account as paid in cash', () => {
    expect(isCashCommission({ income_type: 'supplier', amount: 1, account_id: 'acc-1' })).toBe(true)
    expect(isCashCommission({ income_type: 'supplier', amount: 1, account_id: null })).toBe(false)
  })

  it('keeps a damage refund out of both', () => {
    // Goods sent back is its own thing. Counting it as commission would make
    // the Commission column include breakages.
    const refund = { income_type: 'supplier', amount: 1, account_id: null, damage_entry_id: 'dmg-1' }
    expect(isReturn(refund)).toBe(true)
    expect(isCreditedCommission(refund)).toBe(false)
    expect(isCashCommission(refund)).toBe(false)
  })

  it('ignores income that is not from a supplier at all', () => {
    // The Loan module books profit received as Other Income with type "other".
    expect(isCreditedCommission({ income_type: 'other', amount: 1, account_id: null })).toBe(false)
    expect(isCashCommission({ income_type: 'other', amount: 1, account_id: 'acc-1' })).toBe(false)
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
  it('adds payment and credited commission into one subtotal that reconciles', () => {
    const [row] = supplierRows({
      suppliers: [sup()],
      purchases: [bill()],
      payments: [{ supplier_id: 'sup-a', amount: 60_000 }],
      incomes: [{ supplier_id: 'sup-a', income_type: 'supplier', amount: 12_000, account_id: null }],
    })
    expect(row.payment).toBe(60_000)
    expect(row.commission).toBe(12_000)
    expect(row.commissionCredited).toBe(12_000)
    expect(row.subtotal).toBe(72_000)
    expect(row.balance).toBe(-28_000)
    expect(row.opening + row.subtotal - row.totalOrder).toBe(row.balance)
  })

  /**
   * The correction that matters most on this page.
   *
   * The Other Income form requires an account, so in practice every commission
   * the owner records is cash that arrived in an account of theirs. Counting it
   * as settling the due - which the design's "Subtotal = Payment + Commission"
   * would have it do - understates what is owed, and the owner pays the
   * supplier short. So it is shown and it moves nothing.
   */
  it('shows cash commission but keeps it out of the subtotal and the balance', () => {
    const [row] = supplierRows({
      suppliers: [sup()],
      purchases: [bill()],
      payments: [],
      incomes: [{ supplier_id: 'sup-a', income_type: 'supplier', amount: 12_000, account_id: 'acc-1' }],
    })
    // Visible, because a column that counted only credited commission would
    // read zero on every row in the real database.
    expect(row.commission).toBe(12_000)
    expect(row.commissionCredited).toBe(0)
    expect(row.subtotal).toBe(0)
    expect(row.balance).toBe(-100_000)
    expect(row.opening + row.subtotal - row.totalOrder).toBe(row.balance)
  })

  it('counts both kinds in the commission column and only one in the balance', () => {
    const [row] = supplierRows({
      suppliers: [sup()],
      purchases: [bill()],
      payments: [],
      incomes: [
        { supplier_id: 'sup-a', income_type: 'supplier', amount: 12_000, account_id: 'acc-1' },
        { supplier_id: 'sup-a', income_type: 'supplier', amount: 3_000, account_id: null },
      ],
    })
    expect(row.commission).toBe(15_000)
    expect(row.commissionCredited).toBe(3_000)
    expect(row.balance).toBe(-97_000)
    expect(row.opening + row.subtotal - row.totalOrder).toBe(row.balance)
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

  it('shows cash commission without moving the balance', () => {
    // It is money the supplier paid you, not money off the bill. Leaving it
    // out would be worse: the owner would look for it and not find it.
    const book = supplierBook({ supplier: sup(), purchases: [], payments: [], incomes: [incomes[1]] })
    const cash = book.find(entry => entry.kind === 'commission')
    expect(cash?.credited).toBe(false)
    expect(cash?.minus).toBe(0)
    expect(cash?.after).toBe(0)
  })

  it('takes credited commission off what you owe', () => {
    const book = supplierBook({ supplier: sup(), purchases: [bill()], payments: [], incomes: [incomes[0]] })
    const credited = book.find(entry => entry.kind === 'commission')
    expect(credited?.credited).toBe(true)
    expect(credited?.minus).toBe(12_000)
    expect(book[book.length - 1].after).toBe(-88_000)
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
