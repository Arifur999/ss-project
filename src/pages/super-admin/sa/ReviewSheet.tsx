import React, { useEffect, useState } from 'react'
import { CheckIcon as Check, WarningCircleIcon as Warn, XIcon as Close } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { updateSubscriptionPayment } from '../../../services/admin.services'
import { adminUpdateSmsPurchase } from '../../../services/sms.services'
import { formatBDT } from '../superAdminLive'
import type { ApprovalRow } from './approvals'
import { announceApprovalsChanged } from './useApprovalCount'
import { SAFact, SAPill } from './ui'

/**
 * Approve or reject one payment.
 *
 * The same calls the Payments and SMS pages made: a plan payment becomes
 * "paid" (which activates the owner's plan on the server) or "failed"; an SMS
 * pack becomes "paid" (which adds the credits) or "rejected".
 */
export async function decide(row: ApprovalRow, approve: boolean) {
  if (row.kind === 'plan') {
    await updateSubscriptionPayment(row.id, { status: approve ? 'paid' : 'failed' })
  } else {
    await adminUpdateSmsPurchase(row.id, approve ? 'paid' : 'rejected')
  }
  announceApprovalsChanged()
}

export function when(value: string) {
  if (!value) return '-'
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return '-'
  const today = new Date()
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`
  if (date.toDateString() === yesterday.toDateString()) return `Yesterday, ${time}`
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) + `, ${time}`
}

export function StatePill({ row }: { row: ApprovalRow }) {
  if (row.state === 'waiting') return <SAPill tone="amber">Waiting</SAPill>
  if (row.state === 'approved') return <SAPill tone="green">Approved</SAPill>
  return <SAPill tone="red">{row.rawStatus === 'refunded' ? 'Refunded' : 'Rejected'}</SAPill>
}

export function KindPill({ kind }: { kind: ApprovalRow['kind'] }) {
  return kind === 'plan' ? <SAPill tone="indigo" small>Plan</SAPill> : <SAPill tone="blue" small>SMS</SAPill>
}

/**
 * The review sheet: the amount, the facts to check against the bKash
 * statement, and - for a payment still waiting - Approve and Reject.
 *
 * Approve stays off until the admin ticks that they found the TrxID and amount
 * in the statement. One wrong tap on Approve hands out a paid plan; the tick
 * is the moment of checking, made into a step.
 */
export default function ReviewSheet({ row, sameTrx, onClose, onDone }: {
  row: ApprovalRow
  /** The other invoices that carry the same TrxID, if any. */
  sameTrx: string[]
  onClose: () => void
  onDone: () => void
}) {
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null)

  useEffect(() => {
    function onKey(event: KeyboardEvent) { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function act(approve: boolean) {
    setBusy(approve ? 'approve' : 'reject')
    try {
      await decide(row, approve)
      toast.success(approve
        ? (row.kind === 'plan' ? 'Payment approved - plan activated' : 'Approved - credits added to wallet')
        : 'Payment rejected')
      onDone()
    } catch (error: any) {
      toast.error(error.message || 'Could not update the payment')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-[rgba(4,0,24,0.35)]" onClick={onClose} />
      <aside role="dialog" aria-label="Review payment" className="relative flex h-full w-full max-w-[440px] flex-col bg-white shadow-2xl">
        <div className="flex items-start justify-between border-b px-[22px] py-5" style={{ borderColor: '#f0f0f4' }}>
          <div>
            <p className="font-mono text-xs font-bold text-[color:var(--sa-muted)]">{row.invoice}</p>
            <h2 className="mt-1 text-xl font-extrabold text-[color:var(--sa-ink)]">Review payment</h2>
          </div>
          <button type="button" className="rounded-lg p-1.5 text-[color:var(--sa-muted)] hover:bg-[#f5f5f7]" onClick={onClose} aria-label="Close">
            <Close size={18} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-[22px] py-5">
          <div className="rounded-[14px] bg-[#f8f8fa] px-4 py-4">
            <p className="text-[13px] text-[color:var(--sa-muted)]">Amount sent</p>
            <p className="mt-1 text-[30px] font-extrabold leading-tight text-[color:var(--sa-ink)]">{formatBDT(row.amount)}</p>
            <p className="mt-2 flex items-center gap-2 text-[13.5px] text-[color:var(--sa-ink-2)]"><KindPill kind={row.kind} /> {row.what}</p>
          </div>

          {sameTrx.length > 0 && (
            <div className="flex gap-2.5 rounded-[12px] border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-[13px] text-[color:var(--sa-ink-2)]">
              <Warn size={17} className="mt-0.5 shrink-0 text-[#dc2626]" />
              <span>
                <b className="text-[#b91c1c]">This TrxID was already used</b> on {sameTrx.join(', ')}. One bKash payment can only pay one invoice.
                Ask the owner for the right TrxID before approving.
              </span>
            </div>
          )}

          <div>
            <SAFact label="Business">{row.business}</SAFact>
            <SAFact label="Owner">{[row.ownerName, row.phone].filter(part => part && part !== '-').join(' · ') || '-'}</SAFact>
            <SAFact label="bKash sender">{row.sender}</SAFact>
            <SAFact label="TrxID"><span className="font-mono">{row.trx}</span></SAFact>
            <SAFact label="Sent">{when(row.at)}</SAFact>
            <SAFact label="Status"><StatePill row={row} /></SAFact>
          </div>

          {row.state === 'waiting' && (
            <label className="flex cursor-pointer items-start gap-3 rounded-[12px] border px-4 py-3.5 text-[13.5px] text-[color:var(--sa-ink-2)]" style={{ borderColor: 'var(--sa-line)' }}>
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#040018]" checked={checked} onChange={event => setChecked(event.target.checked)} />
              <span>I found this TrxID and amount in the bKash statement.</span>
            </label>
          )}
        </div>

        {row.state === 'waiting' && (
          <div className="flex gap-2.5 border-t px-[22px] py-4" style={{ borderColor: '#f0f0f4' }}>
            <button type="button" className="sa-btn-danger flex-1" disabled={!!busy} onClick={() => act(false)}>
              {busy === 'reject' ? 'Rejecting...' : 'Reject'}
            </button>
            <button type="button" className="sa-btn-dark flex-[2]" style={{ background: checked ? '#16a34a' : undefined }} disabled={!checked || !!busy} onClick={() => act(true)}>
              <Check size={16} /> {busy === 'approve' ? 'Approving...' : row.kind === 'plan' ? 'Approve and activate' : 'Approve and add credits'}
            </button>
          </div>
        )}
      </aside>
    </div>
  )
}
