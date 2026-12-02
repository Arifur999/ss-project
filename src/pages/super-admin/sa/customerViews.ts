// ---------------------------------------------------------------------------
// The views on the Customers page: All, On trial, Paying, Ends in 7 days, and
// the rest. One list of owners, cut different ways - so the rules for which
// owner belongs in which view live here, in one place, with tests, rather than
// in five pages that each had their own idea (Owners, Free Trial, Active,
// Churned and Manage Owners were five separate screens before).
// ---------------------------------------------------------------------------

export type CustomerView =
  | 'all'
  | 'trial'
  | 'paying'
  | 'ending'
  | 'never'
  | 'dups'
  | 'pending'
  | 'expired'
  | 'blocked'
  | 'churned'

/** What the views need to know about an owner. */
export type ViewOwner = {
  owner_id: string
  phone: string
  planType: 'free_trial' | 'monthly' | 'yearly' | string
  /** lib/subscriptionState's answer: unstarted / pending / trial / active / expired / blocked / suspended. */
  effectiveStatus: string
  expiryDate: string | null
  lastActive: string | null
}

export const VIEW_LABELS: Record<CustomerView, string> = {
  all: 'All',
  trial: 'On trial',
  paying: 'Paying',
  ending: 'Ends in 7 days',
  never: 'Never logged in',
  dups: 'Possible duplicates',
  pending: 'Payment pending',
  expired: 'Expired',
  blocked: 'Blocked',
  churned: 'Paid before, left',
}

/** A short note shown above the table for the views that need one. */
export const VIEW_NOTES: Partial<Record<CustomerView, string>> = {
  never: 'These owners registered but never opened the software. A short call in the first 2 days helps them get started.',
  dups: 'The same phone number is on more than one account. Keep the one they use and block the others, so trials are not repeated.',
  ending: 'Trials and plans that end within 7 days. Remind them now so they pay before access stops.',
  pending: 'They have sent a bKash payment that is waiting for you. Approve it from Approvals.',
  churned: 'These owners paid before but are not on a plan now. Send a follow-up email from their profile.',
}

const DAY = 86_400_000

/** Whole days until the expiry, negative once it has passed, null without one. */
export function daysUntil(expiry: string | null | undefined, now: Date = new Date()): number | null {
  if (!expiry) return null
  const at = new Date(expiry).getTime()
  if (!Number.isFinite(at)) return null
  return Math.ceil((at - now.getTime()) / DAY)
}

const isLive = (owner: ViewOwner) => owner.effectiveStatus === 'active' || owner.effectiveStatus === 'trial'
const isPaidPlan = (owner: ViewOwner) => owner.planType === 'monthly' || owner.planType === 'yearly'

/** Digits only, with a leading 88 dropped: 01712-345678 and +8801712345678 are one number. */
export function phoneKey(phone: string | null | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '')
  const local = digits.startsWith('880') ? digits.slice(2) : digits
  return local.length >= 10 ? local : ''
}

/** The owner_ids whose phone number another owner also has. */
export function duplicateIds(owners: ViewOwner[]): Set<string> {
  const byPhone = new Map<string, string[]>()
  for (const owner of owners) {
    const key = phoneKey(owner.phone)
    if (!key) continue
    byPhone.set(key, [...(byPhone.get(key) || []), owner.owner_id])
  }
  const ids = new Set<string>()
  for (const list of byPhone.values()) if (list.length > 1) list.forEach(id => ids.add(id))
  return ids
}

/**
 * Whether an owner belongs in a view.
 *
 * `context` carries what cannot be read off one owner: who shares a phone
 * number, and who is on the churned list (the server decides that - it knows
 * who has paid before).
 */
export function inView(
  owner: ViewOwner,
  view: CustomerView,
  context: { dups: Set<string>; churned: Set<string> },
  now: Date = new Date(),
): boolean {
  switch (view) {
    case 'all':
      return true
    case 'trial':
      return owner.planType === 'free_trial' && isLive(owner)
    case 'paying':
      return isPaidPlan(owner) && isLive(owner)
    case 'ending': {
      const days = daysUntil(owner.expiryDate, now)
      return isLive(owner) && days !== null && days >= 0 && days <= 7
    }
    case 'never':
      return !owner.lastActive
    case 'dups':
      return context.dups.has(owner.owner_id)
    case 'pending':
      return owner.effectiveStatus === 'pending'
    case 'expired':
      return owner.effectiveStatus === 'expired'
    case 'blocked':
      return owner.effectiveStatus === 'blocked' || owner.effectiveStatus === 'suspended'
    case 'churned':
      return context.churned.has(owner.owner_id)
  }
}

export const VIEW_ORDER: CustomerView[] = ['all', 'trial', 'paying', 'ending', 'never', 'dups', 'pending', 'expired', 'blocked', 'churned']

/** How many owners each view holds - the numbers on the chips. */
export function countViews(
  owners: ViewOwner[],
  context: { dups: Set<string>; churned: Set<string> },
  now: Date = new Date(),
): Record<CustomerView, number> {
  const counts = Object.fromEntries(VIEW_ORDER.map(view => [view, 0])) as Record<CustomerView, number>
  for (const owner of owners) {
    for (const view of VIEW_ORDER) if (inView(owner, view, context, now)) counts[view] += 1
  }
  return counts
}

/** The older pages' addresses, and the view each one now opens on. */
export const LEGACY_VIEW: Record<string, CustomerView> = {
  owners: 'all',
  'free-trial': 'trial',
  'active-customers': 'paying',
  churned: 'churned',
  'manage-owners': 'all',
}
