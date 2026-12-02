import { useCallback, useEffect, useState } from 'react'
import { getSubscriptionPayments } from '../../../services/admin.services'
import { adminGetSmsPurchases } from '../../../services/sms.services'

// The number beside "Approvals" in the menu: plan payments and SMS packs that
// owners have paid for and are waiting on the admin to approve. Read when the
// shell mounts and every minute after, and again whenever a page says it has
// approved or rejected something (the event below), so the number drops the
// moment the work is done rather than on the next poll.

export const APPROVALS_CHANGED = 'sa-approvals-changed'

export function announceApprovalsChanged() {
  window.dispatchEvent(new Event(APPROVALS_CHANGED))
}

export function useApprovalCount(): number {
  const [count, setCount] = useState(0)

  const load = useCallback(async () => {
    try {
      const [payments, purchases] = await Promise.all([
        getSubscriptionPayments().catch(() => []),
        adminGetSmsPurchases().catch(() => []),
      ])
      const waiting =
        (payments || []).filter((row: any) => row.status === 'pending').length +
        (purchases || []).filter((row: any) => row.status === 'pending').length
      setCount(waiting)
    } catch {
      // A menu badge is not worth an error message.
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(), 60_000)
    const onChange = () => void load()
    window.addEventListener(APPROVALS_CHANGED, onChange)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(APPROVALS_CHANGED, onChange)
    }
  }, [load])

  return count
}
