import { describe, expect, it } from 'vitest'
import { byNewest, fromPlanPayment, fromSmsPurchase, repeatedTrx, stateOf } from './approvals'

const planRow = {
  id: 'p1',
  owner_id: 'o1',
  invoice_no: 'SUB-1',
  plan_type: 'yearly',
  amount: '9900',
  sender_number: '01672-418906',
  trx_id: 'BKH7Q2M9XA',
  status: 'pending',
  created_at: '2026-12-01T07:12:00Z',
  owner: { id: 'o1', full_name: 'Imran Kabir', phone: '01672418906', email: 'i@x.com', subscription: { business_name: 'Royal Oak Gallery' } },
}

const smsRow = {
  id: 's1',
  owner_id: 'o2',
  invoice_no: 'SMS-1',
  package_name: 'Enterprise Pack',
  sms_count: 1000,
  amount: 450,
  sender_number: '01556-730214',
  trx_id: 'bkh7q2m9xa',
  status: 'paid',
  created_at: '2026-12-01T04:40:00Z',
  owner_name: 'Shafiqul Islam',
}

describe('stateOf', () => {
  it('reads the server words as the three states the page shows', () => {
    expect(stateOf('pending')).toBe('waiting')
    expect(stateOf('paid')).toBe('approved')
    expect(stateOf('failed')).toBe('rejected')
    expect(stateOf('rejected')).toBe('rejected')
    expect(stateOf('refunded')).toBe('rejected')
  })
})

describe('the two kinds of payment', () => {
  it('reads a plan payment with its owner', () => {
    const row = fromPlanPayment(planRow)
    expect(row).toMatchObject({ key: 'plan:p1', kind: 'plan', business: 'Royal Oak Gallery', what: 'Yearly plan, 12 months', amount: 9900, state: 'waiting', ownerId: 'o1' })
  })

  it('reads an SMS purchase and looks its owner up', () => {
    const owners = new Map([['o2', { business: 'Rupali Wood Craft', name: 'Shafiqul Islam', phone: '01556730214', email: 'r@x.com' }]])
    const row = fromSmsPurchase(smsRow, owners)
    expect(row).toMatchObject({ key: 'sms:s1', kind: 'sms', business: 'Rupali Wood Craft', what: 'Enterprise Pack, 1,000 SMS', state: 'approved' })
  })

  it('still names the owner of an SMS purchase it cannot look up', () => {
    expect(fromSmsPurchase(smsRow, new Map()).business).toBe('Shafiqul Islam')
  })
})

describe('repeatedTrx', () => {
  // One bKash transaction pays for one thing.
  it('flags a TrxID used on two payments, whatever its case', () => {
    const rows = [fromPlanPayment(planRow), fromSmsPurchase(smsRow, new Map())]
    expect([...repeatedTrx(rows)]).toEqual(['BKH7Q2M9XA'])
  })

  it('ignores a missing TrxID', () => {
    const rows = [fromPlanPayment({ ...planRow, trx_id: '' }), fromPlanPayment({ ...planRow, id: 'p2', trx_id: '' })]
    expect(repeatedTrx(rows).size).toBe(0)
  })
})

describe('byNewest', () => {
  it('puts the latest payment first', () => {
    const rows = [fromSmsPurchase(smsRow, new Map()), fromPlanPayment(planRow)].sort(byNewest)
    expect(rows[0].kind).toBe('plan')
  })
})
