import { grantTrialExtension, updateOwnerSubscription } from '../../../services/admin.services'
import { toISODate } from '../../../lib/utils'
import type { LiveOwner, OwnerPlan, OwnerStatus, PlanType } from '../superAdminLive'

// ---------------------------------------------------------------------------
// Everything the super admin can do to an owner's subscription, gathered from
// the five pages that each held a share of it (Owners, Free Trial, Active
// Customers, Churned, Manage Owners). The payloads are exactly the ones those
// pages sent - the rebuild moved the buttons, not what they do.
// ---------------------------------------------------------------------------

export const MANUAL_PLANS: Array<{ value: PlanType; label: string; legacyPlan: OwnerPlan; months: number }> = [
  { value: 'monthly', label: 'Monthly', legacyPlan: 'Starter', months: 1 },
  { value: 'yearly', label: 'Yearly', legacyPlan: 'Enterprise', months: 12 },
]

export const PLAN_OPTIONS: OwnerPlan[] = ['Trial', 'Starter', 'Growth', 'Enterprise']

// The edit form WRITES its value to the subscription, so it may only offer the
// five the database stores. "suspended" lives on plan_status, and "unstarted"
// is what the dates say, not a flag.
export const EDITABLE_STATUSES: OwnerStatus[] = ['pending', 'active', 'blocked', 'expired', 'trial']

function addMonthsIso(months: number) {
  const date = new Date()
  date.setMonth(date.getMonth() + months)
  return date.toISOString()
}

function endOfDayIso(value: string) {
  if (!value) return null
  return new Date(`${value}T23:59:59`).toISOString()
}

// toISODate reads the local calendar. toISOString() converts to UTC first, and
// Bangladesh is six hours ahead - so a date shown in an input came out a day early.
export function toInputDate(value?: string | null) {
  if (!value) return ''
  const parsed = new Date(value)
  return isNaN(parsed.getTime()) ? '' : toISODate(parsed)
}

/** Activate on a monthly plan from today - the old "Approve" tick. */
export function activateOwner(owner: LiveOwner) {
  const expiry = new Date()
  expiry.setMonth(expiry.getMonth() + 1)
  return updateOwnerSubscription(owner.owner_id, {
    status: 'active',
    plan: owner.plan === 'Trial' ? 'Starter' : owner.plan,
    active_until: expiry.toISOString(),
    plan_type: 'monthly',
    plan_status: 'active',
    start_date: new Date().toISOString(),
    expiry_date: expiry.toISOString(),
    blocked_reason: '',
  })
}

export function blockOwner(owner: LiveOwner) {
  return updateOwnerSubscription(owner.owner_id, {
    status: 'blocked',
    plan_status: 'suspended',
    blocked_reason: 'Blocked by super admin',
  })
}

/** Lift a block, keeping the expiry the account already had. */
export function unblockOwner(owner: LiveOwner) {
  const now = new Date().toISOString()
  return updateOwnerSubscription(owner.owner_id, {
    status: 'active',
    plan_status: 'active',
    blocked_reason: '',
    expiry_date: owner.expiryDate || now,
  })
}

export function expireOwner(owner: LiveOwner) {
  const now = new Date().toISOString()
  return updateOwnerSubscription(owner.owner_id, {
    status: 'expired',
    active_until: now,
    plan_status: 'expired',
    expiry_date: now,
  })
}

/** Exactly 7 more trial days, from the server's own rule. */
export function grantSevenDays(owner: LiveOwner) {
  return grantTrialExtension(owner.owner_id)
}

/** 30 more days on the current plan, from today or from the expiry if that is later. */
export function extendThirtyDays(owner: LiveOwner) {
  const base = new Date(Math.max(Date.now(), owner.expiryDate ? new Date(owner.expiryDate).getTime() : 0))
  base.setDate(base.getDate() + 30)
  return updateOwnerSubscription(owner.owner_id, {
    expiry_date: base.toISOString(),
    active_until: base.toISOString(),
    status: 'active',
    plan_status: 'active',
    blocked_reason: '',
  })
}

export function changePlan(owner: LiveOwner, planType: PlanType) {
  const option = MANUAL_PLANS.find(item => item.value === planType)
  if (!option) return Promise.reject(new Error('Unknown plan'))
  const now = new Date().toISOString()
  const expiry = addMonthsIso(option.months)
  return updateOwnerSubscription(owner.owner_id, {
    plan_type: option.value,
    plan_status: 'active',
    plan: option.legacyPlan,
    status: 'active',
    start_date: now,
    expiry_date: expiry,
    active_until: expiry,
    blocked_reason: '',
  })
}

export type OwnerEditForm = {
  business: string
  plan: OwnerPlan
  status: OwnerStatus
  trialEnd: string
  activeUntil: string
  blockedReason: string
}

export function editFormFor(owner: LiveOwner): OwnerEditForm {
  return {
    business: owner.business,
    plan: owner.plan,
    status: owner.status,
    trialEnd: toInputDate(owner.trialEnd),
    activeUntil: toInputDate(owner.activeUntil),
    blockedReason: owner.blockedReason,
  }
}

export function saveEdit(owner: LiveOwner, form: OwnerEditForm) {
  return updateOwnerSubscription(owner.owner_id, {
    business_name: form.business,
    plan: form.plan,
    status: form.status === 'suspended' ? 'blocked' : form.status,
    trial_end: endOfDayIso(form.trialEnd),
    active_until: endOfDayIso(form.activeUntil),
    plan_type: form.plan === 'Trial' ? 'free_trial' : 'monthly',
    plan_status: form.status === 'expired'
      ? 'expired'
      : (form.status === 'blocked' || form.status === 'suspended')
        ? 'suspended'
        : 'active',
    expiry_date: endOfDayIso(form.activeUntil) || endOfDayIso(form.trialEnd),
    blocked_reason: form.blockedReason,
  })
}
