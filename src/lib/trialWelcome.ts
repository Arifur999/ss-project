// ---------------------------------------------------------------------------
// The one-time "your free trial has started" popup after registering.
//
// Registration starts the trial by itself - there is no card to press any
// more - so something has to tell the new owner that it is running, that it
// costs nothing, and when it ends. A toast was not enough: it is gone in three
// seconds, usually while the dashboard is still loading under it.
//
// Register.tsx raises the flag when the emailed code is accepted; the popup in
// Layout takes it down the first time it draws. sessionStorage, not
// localStorage: it must not outlive the tab and greet somebody else who signs
// in on the same computer next week.
// ---------------------------------------------------------------------------

import { daysLeft, planState, type SubscriptionLike } from './subscriptionState'

const FLAG = 'trial_started_welcome_v1'

/** Called once, at the moment a new registration is confirmed. */
export function markTrialWelcome(): void {
  try {
    sessionStorage.setItem(FLAG, '1')
  } catch {
    // storage unavailable - the owner simply gets no popup
  }
}

export function hasTrialWelcome(): boolean {
  try {
    return sessionStorage.getItem(FLAG) === '1'
  } catch {
    return false
  }
}

export function clearTrialWelcome(): void {
  try {
    sessionStorage.removeItem(FLAG)
  } catch {
    // nothing to clear
  }
}

/**
 * How many days to announce, or null when there is no trial to announce.
 *
 * Null unless the plan is a free trial that is live right now. The popup says
 * "your trial has started", and saying it over an account whose trial did not
 * start - a server that refused, a blocked sign-up - would be the product
 * contradicting itself on its first screen.
 */
export function trialWelcomeDays(
  subscription: (SubscriptionLike & { plan_type?: string | null }) | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!subscription) return null
  if (subscription.plan_type !== 'free_trial') return null
  if (planState(subscription, now) !== 'active') return null
  const days = daysLeft(subscription, now)
  return days !== null && days > 0 ? days : null
}
