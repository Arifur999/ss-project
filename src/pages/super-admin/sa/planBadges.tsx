import React from 'react'
import { SAPill } from './ui'
import { daysUntil } from './customerViews'

// How the design shows an owner's plan and what is left of it - shared by the
// Customers list, the profile and the overview, so the three always agree.

export function PlanPill({ planType, status }: { planType: string; status: string }) {
  if (status === 'blocked' || status === 'suspended') return <SAPill tone="red">Blocked</SAPill>
  if (status === 'expired') return <SAPill tone="gray">Expired</SAPill>
  if (status === 'pending') return <SAPill tone="orange">Payment pending</SAPill>
  if (status === 'unstarted') return <SAPill tone="gray">No plan yet</SAPill>
  if (planType === 'yearly') return <SAPill tone="emerald">Yearly</SAPill>
  if (planType === 'monthly') return <SAPill tone="green">Monthly</SAPill>
  return <SAPill tone="indigo">Free Trial</SAPill>
}

const fmt = (value: string | null | undefined) => {
  if (!value) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

/** "6 days / until 07 Dec", red when a week or less is left. */
export function DaysLeft({ expiry, status }: { expiry: string | null | undefined; status: string }) {
  if (status === 'blocked' || status === 'suspended') {
    return (
      <div>
        <div className="font-bold text-[color:var(--sa-muted)]">No access</div>
        <div className="text-xs text-[color:var(--sa-faint)]">Blocked</div>
      </div>
    )
  }
  const days = daysUntil(expiry)
  if (days === null) return <span className="text-[color:var(--sa-faint)]">-</span>
  if (days < 0 || status === 'expired') {
    return (
      <div>
        <div className="font-bold text-[color:var(--sa-muted)]">Ended</div>
        <div className="text-xs text-[color:var(--sa-faint)]">on {fmt(expiry)}</div>
      </div>
    )
  }
  const urgent = days <= 7
  return (
    <div>
      <div className={`font-bold ${urgent ? (days <= 3 ? 'text-[#dc2626]' : 'text-[#d97706]') : 'text-[color:var(--sa-ink)]'}`}>
        {days} day{days === 1 ? '' : 's'}
      </div>
      <div className="text-xs text-[color:var(--sa-faint)]">until {fmt(expiry)}</div>
    </div>
  )
}

/** A trial that ends soon, said the way the design says it: "Ends today", "2 days left". */
export function EndsPill({ expiry }: { expiry: string | null | undefined }) {
  const days = daysUntil(expiry)
  if (days === null) return null
  if (days < 0) return <SAPill tone="gray">Ended</SAPill>
  if (days === 0) return <SAPill tone="red">Ends today</SAPill>
  return <SAPill tone={days <= 3 ? 'red' : 'amber'}>{days} day{days === 1 ? '' : 's'} left</SAPill>
}
