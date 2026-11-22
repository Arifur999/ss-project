// ---------------------------------------------------------------------------
// Telling "never started" apart from "ran out".
//
// The database has one word for both. A registration writes plan_status
// "expired" with start_date and expiry_date set to the same instant, because
// the trial does not begin until the owner opens the free-trial card - so from
// the first second of an account, every screen reading plan_status says the
// plan expired. Nothing had expired. Nothing had started.
//
// That is what made clicking a paid plan look like it expired the account:
// choosing a plan writes only pending_plan_type and changes no status, so the
// "expired" the owner saw afterwards was the one that had been there since
// they signed up.
//
// The two cases are distinguishable without a new column. A plan that ever ran
// has an expiry after its start; one that never ran has the two equal, as
// registration left them.
// ---------------------------------------------------------------------------

export type PlanState = 'active' | 'never_started' | 'expired' | 'suspended'

export interface SubscriptionLike {
  plan_status?: string | null
  status?: string | null
  start_date?: string | Date | null
  expiry_date?: string | Date | null
}

const time = (value: unknown): number | null => {
  if (!value) return null
  const at = new Date(value as string).getTime()
  return Number.isFinite(at) ? at : null
}

/**
 * Where a subscription actually stands.
 *
 * Suspension is checked first because it is the operative fact however the
 * dates happen to sit: an owner the super admin blocked is blocked whether or
 * not their trial ever ran.
 */
export function planState(subscription: SubscriptionLike | null | undefined, now: Date = new Date()): PlanState {
  if (!subscription) return 'never_started'

  if (subscription.plan_status === 'suspended' || subscription.status === 'blocked') return 'suspended'

  const start = time(subscription.start_date)
  const expiry = time(subscription.expiry_date)

  if (subscription.plan_status === 'active' && expiry !== null && expiry > now.getTime()) return 'active'

  // Registration leaves these equal. Anything that ever granted access - a
  // trial, an approved payment - pushes the expiry past the start.
  if (expiry === null || start === null || expiry <= start) return 'never_started'

  return 'expired'
}

/**
 * Days of access left, or null when the question does not apply.
 *
 * Null for a plan that never started: "-1 days" is an answer to a question
 * nobody asked, and showing it is how the account came to look expired on the
 * day it was opened.
 */
export function daysLeft(subscription: SubscriptionLike | null | undefined, now: Date = new Date()): number | null {
  if (planState(subscription, now) === 'never_started') return null
  const expiry = time(subscription?.expiry_date)
  if (expiry === null) return null
  return Math.ceil((expiry - now.getTime()) / 86_400_000)
}

/** Whether an expiry date is worth putting on screen at all. */
export function hasRealExpiry(subscription: SubscriptionLike | null | undefined, now: Date = new Date()): boolean {
  return planState(subscription, now) !== 'never_started'
}
