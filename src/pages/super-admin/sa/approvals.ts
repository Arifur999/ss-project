// ---------------------------------------------------------------------------
// Plan payments and SMS packs in one queue.
//
// An owner pays for either the same way - bKash Send Money, then the sender
// number and TrxID typed in - and the admin checks either against the same
// bKash statement. They lived on two pages (Payments, and the bottom of SMS);
// here they are one list, each row saying which kind it is.
// ---------------------------------------------------------------------------

export type ApprovalKind = 'plan' | 'sms'
export type ApprovalState = 'waiting' | 'approved' | 'rejected'

export type ApprovalRow = {
  /** Unique across both kinds. */
  key: string
  kind: ApprovalKind
  id: string
  invoice: string
  ownerId: string
  business: string
  ownerName: string
  phone: string
  email: string
  /** "Monthly plan" / "Enterprise pack, 1,000 SMS". */
  what: string
  amount: number
  sender: string
  trx: string
  /** When it was sent, ISO. */
  at: string
  state: ApprovalState
  /** The server's own word: pending / paid / failed / refunded / rejected. */
  rawStatus: string
}

export function stateOf(rawStatus: string): ApprovalState {
  if (rawStatus === 'pending') return 'waiting'
  if (rawStatus === 'paid') return 'approved'
  return 'rejected'
}

const planWhat = (planType: string | null | undefined) =>
  planType === 'yearly' ? 'Yearly plan, 12 months' : planType === 'monthly' ? 'Monthly plan, 1 month' : 'Plan'

type OwnerInfo = { business?: string; name?: string; phone?: string; email?: string }

/** A row of GET /super-admin/payments. */
export function fromPlanPayment(row: any): ApprovalRow {
  const owner = row?.owner || {}
  return {
    key: `plan:${row.id}`,
    kind: 'plan',
    id: String(row.id),
    invoice: row.invoice_no || String(row.id),
    ownerId: String(row.owner_id || owner.id || ''),
    business: owner.subscription?.business_name || owner.full_name || owner.email || '-',
    ownerName: owner.full_name || '-',
    phone: owner.phone || '-',
    email: owner.email || '-',
    what: planWhat(row.plan_type),
    amount: Number(row.amount || 0),
    sender: row.sender_number || '-',
    trx: row.trx_id || '-',
    at: row.created_at || row.date || '',
    state: stateOf(String(row.status || 'pending')),
    rawStatus: String(row.status || 'pending'),
  }
}

/** A row of GET /sms/admin/purchases, with the owner looked up by id. */
export function fromSmsPurchase(row: any, owners: Map<string, OwnerInfo>): ApprovalRow {
  const owner = owners.get(String(row.owner_id)) || {}
  const credits = Number(row.sms_count || 0)
  return {
    key: `sms:${row.id}`,
    kind: 'sms',
    id: String(row.id),
    invoice: row.invoice_no || String(row.id),
    ownerId: String(row.owner_id || ''),
    business: owner.business || row.owner_name || row.owner_email || '-',
    ownerName: owner.name || row.owner_name || '-',
    phone: owner.phone || '-',
    email: owner.email || row.owner_email || '-',
    what: `${row.package_name || 'SMS pack'}, ${credits.toLocaleString('en-US')} SMS`,
    amount: Number(row.amount || 0),
    sender: row.sender_number || '-',
    trx: row.trx_id || '-',
    at: row.created_at || row.date || '',
    state: stateOf(String(row.status || 'pending')),
    rawStatus: String(row.status || 'pending'),
  }
}

/**
 * The TrxIDs that appear on more than one payment.
 *
 * One bKash transaction pays for one thing. The same TrxID on two rows - a
 * plan and an SMS pack, or two owners - means at least one of them was not
 * really paid, so the design flags it on the row before anyone approves it.
 */
export function repeatedTrx(rows: ApprovalRow[]): Set<string> {
  const seen = new Map<string, number>()
  for (const row of rows) {
    const trx = row.trx.trim().toUpperCase()
    if (!trx || trx === '-') continue
    seen.set(trx, (seen.get(trx) || 0) + 1)
  }
  return new Set([...seen.entries()].filter(([, count]) => count > 1).map(([trx]) => trx))
}

/** Newest first. */
export function byNewest(a: ApprovalRow, b: ApprovalRow) {
  return new Date(b.at).getTime() - new Date(a.at).getTime()
}
