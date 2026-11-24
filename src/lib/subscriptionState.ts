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

export type EffectiveStatus =
  | 'active'
  /** Registered, nothing chosen or paid for yet. Send them to pick a plan. */
  | 'unstarted'
  /** A payment has been submitted and is waiting for the super admin. */
  | 'pending'
  /** A plan really ran and really ended. */
  | 'expired'
  | 'suspended'
  | 'blocked'
  /** No subscription row at all. */
  | 'none'

export interface AccountLike extends SubscriptionLike {
  status?: string | null
}

/**
 * The one answer the whole app asks about an owner's access.
 *
 * This lives here, under test, because getting its ORDER wrong is what made
 * every screen call a new account expired - twice over, and for two different
 * reasons that looked like one.
 *
 * Registration writes plan_status "expired" on purpose, so that the route
 * guard sends a new owner to pick a plan rather than to a lock screen. And
 * submitting a bKash payment writes status "pending" while LEAVING plan_status
 * "expired", because the owner genuinely has no access until it is approved.
 *
 * So plan_status is "expired" in three quite different situations, and the old
 * check read it first. "Waiting for admin approval" was therefore unreachable:
 * an owner who had paid and was waiting was told their subscription had
 * expired, which is the opposite of what had happened.
 *
 * The order below is the fix, and it is the whole point of the function:
 *
 *   suspended / blocked   an administrator's decision outranks every date
 *   pending               a payment is in: that is the news, not the expiry
 *   active                a live plan with time left on it
 *   unstarted             nothing ever ran - not expired, just not begun
 *   expired               something ran, and it ended
 */
export function effectiveStatus(account: AccountLike | null | undefined, now: Date = new Date()): EffectiveStatus {
  if (!account) return 'none'

  if (account.status === 'blocked') return 'blocked'
  if (account.plan_status === 'suspended') return 'suspended'

  // Before any reading of plan_status: a submitted payment leaves plan_status
  // "expired" and it is the pending approval the owner needs to hear about.
  if (account.status === 'pending') return 'pending'

  const state = planState(account, now)
  if (state === 'active') return 'active'
  if (state === 'never_started') return 'unstarted'
  return 'expired'
}

/**
 * Whether this owner should be sent to choose a plan rather than shown a
 * message. Both of these are fixed in the same place - the plan page - and a
 * lock screen would only be a dead end with nothing to press.
 */
export function shouldChoosePlan(status: EffectiveStatus): boolean {
  return status === 'unstarted' || status === 'expired'
}
