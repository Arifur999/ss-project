import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  CaretRightIcon as Caret,
  ClockCountdownIcon as Extend,
  EnvelopeSimpleIcon as Mail,
  MapPinIcon as Pin,
  PhoneIcon as Phone,
  UserIcon as Person,
  WhatsappLogoIcon as WhatsApp,
} from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import Modal from '../../../components/Modal'
import { confirmAction } from '../../../components/ConfirmDialog'
import { getAdminActivities, getSubscriptionPayments, resetOwnerData, sendFollowupEmail } from '../../../services/admin.services'
import { adminGetSmsPurchases } from '../../../services/sms.services'
import { getAllSupportTickets, type SupportTicket } from '../../../services/support.services'
import { friendlyWhen } from '../../../lib/dayRange'
import { formatBDT, formatDate, formatLastActive, loadOwners, planTypeLabel, statusLabel, type LiveOwner, type OwnerPlan, type OwnerStatus, type PlanType } from '../superAdminLive'
import { fromPlanPayment, fromSmsPurchase, repeatedTrx, type ApprovalRow } from './approvals'
import { daysUntil, phoneKey } from './customerViews'
import {
  EDITABLE_STATUSES,
  MANUAL_PLANS,
  PLAN_OPTIONS,
  activateOwner,
  blockOwner,
  changePlan,
  editFormFor,
  expireOwner,
  extendThirtyDays,
  grantSevenDays,
  saveEdit,
  unblockOwner,
  type OwnerEditForm,
} from './ownerActions'
import { DaysLeft, PlanPill } from './planBadges'
import ReviewSheet, { KindPill, StatePill, when } from './ReviewSheet'
import { SAAvatar, SABar, SACard, SACardHead, SAEmpty, SAFact, SAPage, SAPill, SATabs } from './ui'

// ---------------------------------------------------------------------------
// One customer: who they are, their plan and payments, SMS, support and what
// has happened on the account - and every action the admin can take on it.
// The actions were spread over five pages before; here they are together.
// ---------------------------------------------------------------------------

type Tab = 'overview' | 'payments' | 'sms' | 'support' | 'activity'

type ActivityRow = { id: string; action: string; detail: string; actor_email: string; created_at: string }

const actionTitle = (action: string) =>
  String(action || 'activity').split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')

const waNumber = (phone: string) => {
  const key = phoneKey(phone)
  return key ? `88${key}` : ''
}

export default function SuperAdminCustomer() {
  const { ownerId = '' } = useParams()
  const navigate = useNavigate()
  const [owner, setOwner] = useState<LiveOwner | null>(null)
  const [missing, setMissing] = useState(false)
  const [payments, setPayments] = useState<ApprovalRow[]>([])
  const [allTrx, setAllTrx] = useState<ApprovalRow[]>([])
  const [tickets, setTickets] = useState<SupportTicket[]>([])
  const [activity, setActivity] = useState<ActivityRow[]>([])
  const [tab, setTab] = useState<Tab>('overview')
  const [busy, setBusy] = useState(false)
  const [planOpen, setPlanOpen] = useState(false)
  const [editForm, setEditForm] = useState<OwnerEditForm | null>(null)
  const [followUp, setFollowUp] = useState<{ subject: string; message: string } | null>(null)
  const [sending, setSending] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [password, setPassword] = useState('')
  const [reviewing, setReviewing] = useState<ApprovalRow | null>(null)

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load() }, [ownerId])

  async function load() {
    try {
      const [{ owners }, planRows, smsRows, ticketRows, activityRows] = await Promise.all([
        loadOwners(),
        getSubscriptionPayments().catch(() => []),
        adminGetSmsPurchases().catch(() => []),
        getAllSupportTickets().catch(() => [] as SupportTicket[]),
        getAdminActivities(500).catch(() => []),
      ])
      const found = owners.find(item => item.owner_id === ownerId) || null
      setOwner(found)
      setMissing(!found)
      const ownerMap = new Map(owners.map(item => [item.owner_id, { business: item.business, name: item.name, phone: item.phone, email: item.email }]))
      const every = [...(planRows || []).map(fromPlanPayment), ...(smsRows || []).map((row: any) => fromSmsPurchase(row, ownerMap))]
      setAllTrx(every)
      setPayments(every.filter(row => row.ownerId === ownerId).sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()))
      setTickets((ticketRows || []).filter(ticket => ticket.owner_id === ownerId))
      setActivity((activityRows || []).filter((row: any) => row.owner_id === ownerId))
    } catch (error: any) {
      toast.error(error.message || 'Failed to load this customer')
    }
  }

  // Every subscription action reloads the owner, so the page always shows
  // what the server now holds.
  async function run(task: () => Promise<unknown>, done: string) {
    setBusy(true)
    try {
      await task()
      toast.success(done)
      await load()
      return true
    } catch (error: any) {
      toast.error(error.message || 'Action failed')
      return false
    } finally {
      setBusy(false)
    }
  }

  const repeated = useMemo(() => repeatedTrx(allTrx), [allTrx])
  const sameTrxFor = (row: ApprovalRow) =>
    repeated.has(row.trx.trim().toUpperCase())
      ? allTrx.filter(other => other.key !== row.key && other.trx.trim().toUpperCase() === row.trx.trim().toUpperCase()).map(other => other.invoice)
      : []

  if (missing) {
    return (
      <SAPage>
        <SACard pad>
          <SAEmpty>
            This customer was not found. It may have been deleted.{' '}
            <Link to="/super-admin/customers" className="font-semibold text-[color:var(--sa-ink)] underline">Back to customers</Link>
          </SAEmpty>
        </SACard>
      </SAPage>
    )
  }
  if (!owner) {
    return <SAPage><SACard pad><SAEmpty>Loading customer...</SAEmpty></SACard></SAPage>
  }

  const status = owner.effectiveStatus
  const blocked = status === 'blocked' || status === 'suspended'
  const days = daysUntil(owner.expiryDate)
  const planPayments = payments.filter(row => row.kind === 'plan')
  const smsPayments = payments.filter(row => row.kind === 'sms')
  const paidTotal = planPayments.filter(row => row.state === 'approved').reduce((sum, row) => sum + row.amount, 0)
  const periodDays = owner.planType === 'yearly' ? 365 : owner.planType === 'monthly' ? 30 : 14
  const usedShare = days === null ? 0 : Math.max(0, Math.min(100, (days / periodDays) * 100))
  const wa = waNumber(owner.phone)
  const waitingCount = payments.filter(row => row.state === 'waiting').length

  function openFollowUp() {
    setFollowUp({
      subject: `We miss you at ${owner!.business || 'your business workspace'}`,
      message:
        `Hi ${owner!.name || 'there'},\n\n` +
        `We noticed your subscription for "${owner!.business || 'your business'}" has expired. ` +
        `We'd love to have you back — your data is safe and you can pick up right where you left off.\n\n` +
        `Reply to this email or reach us anytime if you have any questions.\n\nThank you.`,
    })
  }

  async function sendFollowUp() {
    if (!followUp) return
    if (!followUp.message.trim()) return toast.error('Write a message first')
    setSending(true)
    try {
      const result = await sendFollowupEmail(owner!.owner_id, { subject: followUp.subject.trim(), message: followUp.message.trim() })
      toast.success(result.sent ? `Email sent to ${result.email}` : 'Email is not configured on the server yet')
      setFollowUp(null)
    } catch (error: any) {
      toast.error(error.message || 'Failed to send email')
    } finally {
      setSending(false)
    }
  }

  async function confirmReset() {
    if (!password.trim()) return toast.error('Enter your password to confirm')
    setBusy(true)
    try {
      const result = await resetOwnerData(owner!.owner_id, password)
      toast.success(result?.message || 'Workspace reset')
      setResetOpen(false)
      setPassword('')
      await load()
    } catch (error: any) {
      toast.error(error.message || 'Reset failed')
    } finally {
      setBusy(false)
    }
  }

  async function toggleBlock() {
    if (blocked) {
      await run(() => unblockOwner(owner!), 'Access restored')
      return
    }
    if (!(await confirmAction({ message: `Block ${owner!.business}? The owner and their staff will not be able to sign in until you unblock them. Their data is kept.` }))) return
    await run(() => blockOwner(owner!), 'Owner blocked')
  }

  return (
    <SAPage>
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px]">
        <Link to="/super-admin/customers" className="text-[color:var(--sa-muted)] hover:text-[color:var(--sa-ink)]">Customers</Link>
        <Caret size={12} className="text-[color:var(--sa-faint)]" />
        <span className="font-semibold text-[color:var(--sa-ink)]">{owner.business}</span>
      </nav>

      <div className="flex flex-wrap items-center gap-4">
        <SAAvatar name={owner.business} size={58} />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="sa-h1">{owner.business}</h1>
            <PlanPill planType={owner.planType} status={status} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px] text-[color:var(--sa-ink-2)]">
            <span className="inline-flex items-center gap-1.5"><Person size={14} className="text-[color:var(--sa-faint)]" />{owner.name}</span>
            {owner.phone !== '-' && <span className="inline-flex items-center gap-1.5"><Phone size={14} className="text-[color:var(--sa-faint)]" />{owner.phone}</span>}
            {owner.email !== '-' && <span className="inline-flex items-center gap-1.5"><Mail size={14} className="text-[color:var(--sa-faint)]" />{owner.email}</span>}
            {owner.address !== '-' && <span className="inline-flex items-center gap-1.5"><Pin size={14} className="text-[color:var(--sa-faint)]" />{owner.address}</span>}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {owner.phone !== '-' && <a className="sa-btn" href={`tel:${owner.phone}`}><Phone size={16} /> Call</a>}
        {wa && <a className="sa-btn" href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer"><WhatsApp size={16} className="text-[#16a34a]" /> WhatsApp</a>}
        <button type="button" className="sa-btn-dark" onClick={() => setPlanOpen(true)}><Extend size={16} /> Extend or change plan</button>
      </div>

      <SATabs
        label="Customer"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: 'Overview' },
          { value: 'payments', label: 'Subscription & payments', count: planPayments.filter(row => row.state === 'waiting').length },
          { value: 'sms', label: 'SMS', count: smsPayments.filter(row => row.state === 'waiting').length },
          { value: 'support', label: 'Support', count: tickets.filter(ticket => ticket.status === 'open').length },
          { value: 'activity', label: 'Activity' },
        ]}
      />

      {tab === 'overview' && (
        <div className="sa-grid-d">
          <div className="flex flex-col gap-4">
            <SACard>
              <SACardHead
                title="Subscription"
                sub={owner.planType === 'free_trial' ? 'Free trial' : `${planTypeLabel(owner.planType)} plan`}
                actions={<PlanPill planType={owner.planType} status={status} />}
              />
              <div className="px-5 pb-5">
                {days !== null && days >= 0 && !blocked && status !== 'expired' ? (
                  <>
                    <div className="flex items-baseline gap-2.5">
                      <span className={`text-[32px] font-extrabold leading-none ${days <= 3 ? 'text-[#dc2626]' : days <= 7 ? 'text-[#d97706]' : 'text-[color:var(--sa-ink)]'}`}>{days}</span>
                      <span className="text-[13.5px] text-[color:var(--sa-muted)]">days left · ends {formatDate(owner.expiryDate)}</span>
                    </div>
                    <div className="mt-3"><SABar value={usedShare} color={days <= 3 ? '#dc2626' : days <= 7 ? '#d97706' : '#16a34a'} /></div>
                  </>
                ) : (
                  <div className="text-[14px] font-semibold text-[color:var(--sa-ink-2)]"><DaysLeft expiry={owner.expiryDate} status={status} /></div>
                )}
                <div className="mt-4 border-t pt-3" style={{ borderColor: '#f0f0f4' }}>
                  <SAFact label="Signed up">{friendlyWhen(owner.joinedAt) || formatDate(owner.joinedAt)}</SAFact>
                  <SAFact label="Plan started">{formatDate(owner.startDate)}</SAFact>
                  <SAFact label="Ends">{formatDate(owner.expiryDate)}</SAFact>
                  <SAFact label="Status">{statusLabel(status)}</SAFact>
                  <SAFact label="Paid so far">{paidTotal > 0 ? `${formatBDT(paidTotal)} · ${planPayments.filter(row => row.state === 'approved').length} payment(s)` : 'None yet'}</SAFact>
                  {owner.blockedReason && <SAFact label="Blocked reason">{owner.blockedReason}</SAFact>}
                </div>
              </div>
            </SACard>

            {waitingCount > 0 && (
              <div className="sa-note" style={{ background: '#fff7ed', color: '#9a3412' }}>
                <span><b>{waitingCount} payment{waitingCount === 1 ? '' : 's'} waiting</b> for your approval.</span>
                <button type="button" className="sa-link ml-auto text-[#9a3412]" onClick={() => setTab(planPayments.some(row => row.state === 'waiting') ? 'payments' : 'sms')}>Review</button>
              </div>
            )}

            <SACard>
              <SACardHead title="Account" sub="What the owner gave when they signed up" />
              <div className="px-5 pb-4">
                <SAFact label="Business">{owner.business}</SAFact>
                <SAFact label="Owner">{owner.name}</SAFact>
                <SAFact label="Phone">{owner.phone}</SAFact>
                <SAFact label="Email">{owner.email}</SAFact>
                <SAFact label="Address">{owner.address}</SAFact>
                <SAFact label="Last active">{formatLastActive(owner.lastActive)}</SAFact>
              </div>
            </SACard>
          </div>

          <div className="flex flex-col gap-4">
            <SACard>
              <SACardHead title="Recent activity" actions={activity.length > 5 ? <button type="button" className="sa-link text-[color:var(--sa-ink)]" onClick={() => setTab('activity')}>See all</button> : undefined} />
              <div className="px-5 pb-4">
                {activity.length === 0 && <p className="py-3 text-[13px] text-[color:var(--sa-faint)]">Nothing recorded yet.</p>}
                {activity.slice(0, 5).map(row => (
                  <div key={row.id} className="flex gap-3 py-2">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#040018]" />
                    <div className="min-w-0">
                      <p className="text-[13.5px] text-[color:var(--sa-ink)]">{row.detail || actionTitle(row.action)}</p>
                      <p className="text-[12px] text-[color:var(--sa-faint)]">{when(row.created_at)}{row.actor_email ? ` · ${row.actor_email}` : ''}</p>
                    </div>
                  </div>
                ))}
              </div>
            </SACard>

            <SACard>
              <SACardHead title="Win them back" sub="Send the owner an email from Furnify" />
              <div className="px-5 pb-5">
                <button type="button" className="sa-btn w-full" onClick={openFollowUp}><Mail size={16} /> Write a follow-up email</button>
              </div>
            </SACard>

            <SACard>
              <SACardHead title={<span className="text-[#dc2626]">Danger zone</span>} />
              <div className="flex flex-col gap-4 px-5 pb-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13.5px] font-bold text-[color:var(--sa-ink)]">{blocked ? 'Restore access' : 'Block access'}</p>
                    <p className="text-[12.5px] text-[color:var(--sa-muted)]">{blocked ? 'Let the owner and staff sign in again.' : 'Owner and staff cannot sign in. Data is kept.'}</p>
                  </div>
                  <button type="button" className={blocked ? 'sa-btn sa-btn-sm' : 'sa-btn-danger sa-btn-sm'} disabled={busy} onClick={toggleBlock}>{blocked ? 'Unblock' : 'Block'}</button>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[13.5px] font-bold text-[color:var(--sa-ink)]">Reset workspace</p>
                    <p className="text-[12.5px] text-[color:var(--sa-muted)]">Deletes all products, sales, purchases and accounts. Needs your password.</p>
                  </div>
                  <button type="button" className="sa-btn-danger sa-btn-sm" disabled={busy} onClick={() => { setPassword(''); setResetOpen(true) }}>Reset</button>
                </div>
              </div>
            </SACard>
          </div>
        </div>
      )}

      {(tab === 'payments' || tab === 'sms') && (
        <SACard>
          <div className="sa-table-wrap">
            <table className="sa-table" style={{ minWidth: 900 }}>
              <thead>
                <tr><th>Invoice</th><th>For</th><th>Amount</th><th>bKash sender</th><th>TrxID</th><th>Sent</th><th>Status</th><th className="sa-right">Action</th></tr>
              </thead>
              <tbody>
                {(tab === 'payments' ? planPayments : smsPayments).map(row => (
                  <tr key={row.key}>
                    <td className="whitespace-nowrap font-semibold">{row.invoice}</td>
                    <td><KindPill kind={row.kind} /><div className="mt-1 text-[12.5px] text-[color:var(--sa-muted)]">{row.what}</div></td>
                    <td className="whitespace-nowrap font-bold">{formatBDT(row.amount)}</td>
                    <td className="whitespace-nowrap">{row.sender}</td>
                    <td className="font-mono text-[12.5px] font-bold">{row.trx}</td>
                    <td className="whitespace-nowrap text-[color:var(--sa-ink-2)]">{when(row.at)}</td>
                    <td><StatePill row={row} /></td>
                    <td className="sa-right">
                      <button type="button" className={row.state === 'waiting' ? 'sa-btn-dark sa-btn-sm' : 'sa-btn sa-btn-sm'} onClick={() => setReviewing(row)}>{row.state === 'waiting' ? 'Review' : 'View'}</button>
                    </td>
                  </tr>
                ))}
                {(tab === 'payments' ? planPayments : smsPayments).length === 0 && (
                  <tr><td colSpan={8}><SAEmpty>{tab === 'payments' ? 'No plan payments yet' : 'No SMS packs bought yet'}</SAEmpty></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </SACard>
      )}

      {tab === 'support' && (
        <SACard>
          {tickets.length === 0 && <SAEmpty>No support tickets from this owner</SAEmpty>}
          {tickets.map(ticket => (
            <div key={ticket.id} className="flex items-center justify-between gap-3 border-b px-5 py-3.5 last:border-b-0" style={{ borderColor: '#f0f0f4' }}>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-bold text-[color:var(--sa-ink)]">{ticket.subject || 'Support ticket'}</p>
                <p className="text-[12.5px] text-[color:var(--sa-muted)]">Opened {when(ticket.created_at)} · {ticket.messages?.length || 0} message(s)</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {ticket.status === 'open' ? <SAPill tone="orange">Waiting for reply</SAPill> : ticket.status === 'answered' ? <SAPill tone="blue">Answered</SAPill> : <SAPill tone="green">Solved</SAPill>}
                <button type="button" className="sa-btn sa-btn-sm" onClick={() => navigate(`/super-admin/support?ticket=${ticket.id}`)}>Open</button>
              </div>
            </div>
          ))}
        </SACard>
      )}

      {tab === 'activity' && (
        <SACard>
          {activity.length === 0 && <SAEmpty>Nothing recorded for this owner yet</SAEmpty>}
          {activity.map(row => (
            <div key={row.id} className="flex gap-3 border-b px-5 py-3 last:border-b-0" style={{ borderColor: '#f0f0f4' }}>
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#040018]" />
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-[color:var(--sa-ink)]">{actionTitle(row.action)}</p>
                {row.detail && <p className="text-[13px] text-[color:var(--sa-ink-2)]">{row.detail}</p>}
                <p className="text-[12px] text-[color:var(--sa-faint)]">{when(row.created_at)}{row.actor_email ? ` · ${row.actor_email}` : ''}</p>
              </div>
            </div>
          ))}
        </SACard>
      )}

      {/* ---- Extend or change plan ---- */}
      <Modal isOpen={planOpen} onClose={() => setPlanOpen(false)} title="Extend or change plan">
        <div className="sa-theme space-y-3">
          <p className="text-[13px] text-[color:var(--sa-muted)]">
            Now: <b className="text-[color:var(--sa-ink)]">{planTypeLabel(owner.planType)}</b>, {statusLabel(status)}{owner.expiryDate ? `, ends ${formatDate(owner.expiryDate)}` : ''}.
          </p>
          <PlanAction title="Give 7 more trial days" text="Exactly 7 days from the current end, or from today if it has ended." label="+7 days" busy={busy}
            onClick={async () => { if (await run(() => grantSevenDays(owner), 'Granted +7 days trial')) setPlanOpen(false) }} />
          <PlanAction title="Extend 30 days" text="30 more days on the current plan, from today or from the end date if later." label="+30 days" busy={busy}
            onClick={async () => { if (await run(() => extendThirtyDays(owner), 'Extended by 30 days')) setPlanOpen(false) }} />
          {MANUAL_PLANS.map(option => (
            <PlanAction key={option.value} title={`Switch to ${option.label}`} text={`Starts today and runs ${option.months === 12 ? '12 months' : '1 month'}. No payment is recorded.`} label={option.label} busy={busy}
              onClick={async () => { if (await run(() => changePlan(owner, option.value as PlanType), `Plan changed to ${option.label}`)) setPlanOpen(false) }} />
          ))}
          <PlanAction title="Activate on Monthly" text="Approve the account and start a monthly plan from today." label="Activate" busy={busy}
            onClick={async () => { if (await run(() => activateOwner(owner), 'Owner approved and activated')) setPlanOpen(false) }} />
          <PlanAction title="Mark as expired" text="Ends access now. The owner can pay to come back." label="Expire" danger busy={busy}
            onClick={async () => { if (await run(() => expireOwner(owner), 'Owner marked as expired')) setPlanOpen(false) }} />
          <div className="border-t pt-3" style={{ borderColor: '#f0f0f4' }}>
            <button type="button" className="sa-btn w-full" onClick={() => { setPlanOpen(false); setEditForm(editFormFor(owner)) }}>Edit subscription details by hand</button>
          </div>
        </div>
      </Modal>

      {/* ---- Edit by hand (the old Owners page's form) ---- */}
      <Modal isOpen={!!editForm} onClose={() => setEditForm(null)} title="Edit subscription">
        {editForm && (
          <div className="sa-theme space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label><span className="sa-label">Business</span><input className="sa-field" value={editForm.business} onChange={event => setEditForm({ ...editForm, business: event.target.value })} /></label>
              <label><span className="sa-label">Plan</span>
                <select className="sa-field" value={editForm.plan} onChange={event => setEditForm({ ...editForm, plan: event.target.value as OwnerPlan })}>
                  {PLAN_OPTIONS.map(plan => <option key={plan} value={plan}>{plan}</option>)}
                </select>
              </label>
              <label><span className="sa-label">Status</span>
                <select className="sa-field" value={editForm.status} onChange={event => setEditForm({ ...editForm, status: event.target.value as OwnerStatus })}>
                  {EDITABLE_STATUSES.map(state => <option key={state} value={state}>{statusLabel(state)}</option>)}
                </select>
              </label>
              <label><span className="sa-label">Trial ends</span><input className="sa-field" type="date" value={editForm.trialEnd} onChange={event => setEditForm({ ...editForm, trialEnd: event.target.value })} /></label>
              <label><span className="sa-label">Active until</span><input className="sa-field" type="date" value={editForm.activeUntil} onChange={event => setEditForm({ ...editForm, activeUntil: event.target.value })} /></label>
              <label className="sm:col-span-2"><span className="sa-label">Blocked reason</span><textarea className="sa-field min-h-20" value={editForm.blockedReason} onChange={event => setEditForm({ ...editForm, blockedReason: event.target.value })} /></label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="sa-btn" onClick={() => setEditForm(null)}>Cancel</button>
              <button type="button" className="sa-btn-dark" disabled={busy} onClick={async () => { if (await run(() => saveEdit(owner, editForm), 'Owner subscription updated')) setEditForm(null) }}>Save</button>
            </div>
          </div>
        )}
      </Modal>

      {/* ---- Follow-up email (the old Churned page's composer) ---- */}
      <Modal isOpen={!!followUp} onClose={() => setFollowUp(null)} title={`Email ${owner.name}`}>
        {followUp && (
          <div className="sa-theme space-y-3">
            <p className="text-[13px] text-[color:var(--sa-muted)]">Goes to {owner.email}.</p>
            <label className="block"><span className="sa-label">Subject</span><input className="sa-field" value={followUp.subject} onChange={event => setFollowUp({ ...followUp, subject: event.target.value })} /></label>
            <label className="block"><span className="sa-label">Message</span><textarea className="sa-field min-h-[180px] resize-y" value={followUp.message} onChange={event => setFollowUp({ ...followUp, message: event.target.value })} /></label>
            <div className="flex justify-end gap-2">
              <button type="button" className="sa-btn" onClick={() => setFollowUp(null)}>Cancel</button>
              <button type="button" className="sa-btn-dark" disabled={sending} onClick={sendFollowUp}>{sending ? 'Sending...' : 'Send email'}</button>
            </div>
          </div>
        )}
      </Modal>

      {/* ---- Reset workspace (the old Manage Owners page's reset) ---- */}
      <Modal isOpen={resetOpen} onClose={() => setResetOpen(false)} title="Reset workspace">
        <div className="sa-theme space-y-3">
          <div className="rounded-[12px] border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-[13px] text-[#991b1b]">
            This permanently deletes <b>all</b> of {owner.business}'s data — products, sales, purchases, customers, suppliers, accounts, expenses, employees, loans — and gives them a clean, fresh start. It cannot be undone.
          </div>
          <label className="block">
            <span className="sa-label">Your admin password, to confirm</span>
            <input className="sa-field" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') void confirmReset() }} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="sa-btn" onClick={() => setResetOpen(false)}>Cancel</button>
            <button type="button" className="sa-btn-danger" style={{ background: '#dc2626', color: '#fff', borderColor: '#dc2626' }} disabled={busy} onClick={confirmReset}>{busy ? 'Resetting...' : 'Delete everything'}</button>
          </div>
        </div>
      </Modal>

      {reviewing && (
        <ReviewSheet row={reviewing} sameTrx={sameTrxFor(reviewing)} onClose={() => setReviewing(null)} onDone={() => { setReviewing(null); void load() }} />
      )}
    </SAPage>
  )
}

function PlanAction({ title, text, label, onClick, busy, danger }: { title: string; text: string; label: string; onClick: () => void; busy: boolean; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[12px] border px-4 py-3" style={{ borderColor: 'var(--sa-line)' }}>
      <div className="min-w-0">
        <p className="text-[13.5px] font-bold text-[color:var(--sa-ink)]">{title}</p>
        <p className="text-[12.5px] text-[color:var(--sa-muted)]">{text}</p>
      </div>
      <button type="button" className={danger ? 'sa-btn-danger sa-btn-sm' : 'sa-btn sa-btn-sm'} disabled={busy} onClick={onClick}>{label}</button>
    </div>
  )
}
