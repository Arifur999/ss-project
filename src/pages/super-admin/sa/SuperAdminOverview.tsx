import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  ArrowRightIcon as Arrow,
  CalendarBlankIcon as Calendar,
  CheckCircleIcon as Check,
  CrownSimpleIcon as Crown,
  ChatTextIcon as Sms,
  PercentIcon as Percent,
  PhoneIcon as Phone,
  TimerIcon as Timer,
  TrendUpIcon as Trend,
  UserPlusIcon as UserPlus,
  WarningCircleIcon as Warn,
  WhatsappLogoIcon as WhatsApp,
} from '@phosphor-icons/react'
import { getSubscriptionPayments } from '../../../services/admin.services'
import { adminGetOtpSmsLog, adminGetSmsBalance, adminGetSmsPurchases, type OtpSmsLog } from '../../../services/sms.services'
import { getAllSupportTickets, type SupportTicket } from '../../../services/support.services'
import { friendlyWhen, inDayRange } from '../../../lib/dayRange'
import { formatBDT, formatLastActive, loadOwners, type LiveOwner } from '../superAdminLive'
import { fromPlanPayment, fromSmsPurchase, repeatedTrx, type ApprovalRow } from './approvals'
import { daysUntil, duplicateIds, inView, phoneKey } from './customerViews'
import { PERIOD_LABELS, countBetween, dailyBars, delta, greeting, periodWindow, type Period } from './overviewData'
import { EndsPill } from './planBadges'
import { SAAvatar, SABar, SACard, SACardHead, SAEmpty, SAPage, SAPill, SASeg } from './ui'

// ---------------------------------------------------------------------------
// Overview: what needs doing today, then how the business is going. Built from
// the design canvas, with every figure taken from data the admin already has:
// owners, payments, the SMS gateway and the support inbox.
// ---------------------------------------------------------------------------

const LOW_BALANCE = 500

export default function SuperAdminOverview() {
  const navigate = useNavigate()
  const [period, setPeriod] = useState<Period>('week')
  const [owners, setOwners] = useState<LiveOwner[]>([])
  const [payments, setPayments] = useState<ApprovalRow[]>([])
  const [balance, setBalance] = useState<number | null>(null)
  const [otp, setOtp] = useState<OtpSmsLog | null>(null)
  const [tickets, setTickets] = useState<SupportTicket[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    void (async () => {
      try {
        const [{ owners: list }, planRows, smsRows] = await Promise.all([
          loadOwners(),
          getSubscriptionPayments().catch(() => []),
          adminGetSmsPurchases().catch(() => []),
        ])
        setOwners(list)
        const ownerMap = new Map(list.map(owner => [owner.owner_id, { business: owner.business, name: owner.name, phone: owner.phone, email: owner.email }] as const))
        setPayments([...(planRows || []).map(fromPlanPayment), ...(smsRows || []).map((row: any) => fromSmsPurchase(row, ownerMap))])
      } finally {
        setLoading(false)
      }
    })()
    // The side panels are best-effort: a gateway or inbox that does not answer
    // leaves its card saying so, never the whole page blank.
    adminGetSmsBalance().then(result => setBalance(result?.balance ?? null)).catch(() => setBalance(null))
    adminGetOtpSmsLog().then(setOtp).catch(() => setOtp(null))
    getAllSupportTickets().then(setTickets).catch(() => setTickets([]))
  }, [])

  const context = useMemo(() => ({ dups: duplicateIds(owners), churned: new Set<string>() }), [owners])
  const range = periodWindow(period)
  const planPayments = payments.filter(row => row.kind === 'plan')
  const approvedPlans = planPayments.filter(row => row.state === 'approved')
  const everPaid = new Set(approvedPlans.map(row => row.ownerId))

  const newSignups = countBetween(owners.map(owner => owner.joinedAt), range.from, range.to)
  const prevSignups = countBetween(owners.map(owner => owner.joinedAt), range.prevFrom, range.from)
  const trials = owners.filter(owner => inView(owner, 'trial', context))
  const paying = owners.filter(owner => inView(owner, 'paying', context))
  const ending = owners.filter(owner => inView(owner, 'ending', context))
  const becamePaid = countBetween(approvedPlans.map(row => row.at), range.from, range.to)
  const income = approvedPlans.filter(row => {
    const at = new Date(row.at).getTime()
    return at >= range.from.getTime() && at < range.to.getTime()
  }).reduce((sum, row) => sum + row.amount, 0)
  const trialToPaid = owners.length ? Math.round((owners.filter(owner => everPaid.has(owner.owner_id)).length / owners.length) * 1000) / 10 : 0
  const newTrials = countBetween(trials.map(owner => owner.joinedAt), range.from, range.to)

  const waiting = payments.filter(row => row.state === 'waiting')
  const repeated = repeatedTrx(payments)
  const twice = waiting.filter(row => repeated.has(row.trx.trim().toUpperCase())).length
  const openTickets = tickets.filter(ticket => ticket.status === 'open')
  const oldestWait = openTickets.reduce((oldest, ticket) => Math.max(oldest, Date.now() - new Date(ticket.last_message_at).getTime()), 0)
  const oldestHours = Math.floor(oldestWait / 3_600_000)

  const bars = useMemo(() => dailyBars(owners.map(owner => owner.joinedAt), approvedPlans.map(row => row.at), 14), [owners, approvedPlans])

  // Trials ending soonest, the ones worth a call before they lapse.
  const callFirst = trials
    .map(owner => ({ owner, days: daysUntil(owner.expiryDate) }))
    .filter(item => item.days !== null && item.days >= 0 && item.days <= 7)
    .sort((a, b) => (a.days as number) - (b.days as number))
    .slice(0, 6)
  const recent = owners
    .filter(owner => inDayRange(owner.joinedAt, 'today') || inDayRange(owner.joinedAt, 'yesterday'))
    .sort((a, b) => new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime())
    .slice(0, 8)

  const stages = [
    { label: 'Signed up', count: owners.length, color: 'var(--sa-dark)' },
    { label: 'Still on free trial', count: trials.length, color: 'var(--sa-dark)' },
    { label: 'Paid at least once', count: owners.filter(owner => everPaid.has(owner.owner_id)).length, color: 'var(--sa-dark)' },
    { label: 'Paying now', count: paying.length, color: '#16a34a' },
    { label: 'Ended, not renewed', count: owners.filter(owner => owner.effectiveStatus === 'expired').length, color: '#d97706' },
  ]
  const never = owners.filter(owner => !owner.lastActive).length

  const alerts = [
    waiting.length > 0
      ? { tone: 'amber', icon: <Check size={18} />, title: `${waiting.length} payment${waiting.length === 1 ? '' : 's'} to approve`, text: twice > 0 ? `Owners are waiting. ${twice} TrxID${twice === 1 ? ' is' : 's are'} used twice.` : 'Owners are waiting for you to check their bKash payment.', cta: 'Review payments', go: '/super-admin/approvals' }
      : { tone: 'green', icon: <Check size={18} />, title: 'No payments waiting', text: 'Every bKash payment has been checked.', cta: 'Open approvals', go: '/super-admin/approvals?status=all' },
    balance !== null && balance < LOW_BALANCE
      ? { tone: 'red', icon: <Sms size={18} />, title: `SMS balance low: ${formatBDT(balance)}`, text: 'Sign-in codes go by email when it runs out. Top up the gateway.', cta: 'Open SMS', go: '/super-admin/sms' }
      : { tone: 'plain', icon: <Sms size={18} />, title: balance === null ? 'SMS balance' : `SMS balance: ${formatBDT(balance)}`, text: balance === null ? 'Could not reach the SMS gateway.' : 'Enough for sign-in codes and owner messages.', cta: 'Open SMS', go: '/super-admin/sms' },
    otp && otp.failed_7_days > 0
      ? { tone: 'red', icon: <Warn size={18} />, title: `${otp.failed_7_days} of ${otp.failed_7_days + otp.sent_7_days} SMS failed`, text: 'Last 7 days. Those codes went to email instead.', cta: 'See failures', go: '/super-admin/sms?tab=codes' }
      : { tone: 'plain', icon: <Warn size={18} />, title: 'Sign-in SMS working', text: otp ? `${otp.sent_7_days} code${otp.sent_7_days === 1 ? '' : 's'} sent in the last 7 days, none failed.` : 'No delivery report yet.', cta: 'Open SMS', go: '/super-admin/sms?tab=codes' },
    openTickets.length > 0
      ? { tone: 'blue', icon: <WhatsApp size={18} />, title: `${openTickets.length} ticket${openTickets.length === 1 ? '' : 's'} waiting`, text: oldestHours > 0 ? `Oldest is waiting ${oldestHours} hour${oldestHours === 1 ? '' : 's'}.` : 'Waiting for your reply.', cta: 'Open support', go: '/super-admin/support' }
      : { tone: 'plain', icon: <WhatsApp size={18} />, title: 'No tickets waiting', text: 'Every owner question has an answer.', cta: 'Open support', go: '/super-admin/support' },
  ]

  const toneBox: Record<string, { box: string; icon: string; cta: string }> = {
    amber: { box: 'border-[#fde68a] bg-[#fffbeb]', icon: 'border-[#fde68a] text-[#c2410c]', cta: 'text-[#c2410c]' },
    red: { box: 'border-[#fecaca] bg-[#fef2f2]', icon: 'border-[#fecaca] text-[#dc2626]', cta: 'text-[#dc2626]' },
    blue: { box: 'border-[#bfdbfe] bg-[#eff6ff]', icon: 'border-[#bfdbfe] text-[#1d4ed8]', cta: 'text-[#1d4ed8]' },
    green: { box: 'border-[#bbf7d0] bg-[#f0fdf4]', icon: 'border-[#bbf7d0] text-[#16a34a]', cta: 'text-[#15803d]' },
    plain: { box: 'border-[color:var(--sa-line)] bg-white', icon: 'border-[color:var(--sa-line)] text-[color:var(--sa-muted)]', cta: 'text-[color:var(--sa-ink)]' },
  }

  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })

  return (
    <SAPage>
      <div className="sa-head">
        <div>
          <h1 className="sa-h1">{greeting()}, Admin</h1>
          <p className="sa-sub">Here is how Furnify is doing on {today}</p>
        </div>
        <SASeg label="Period" value={period} onChange={setPeriod} options={(Object.keys(PERIOD_LABELS) as Period[]).map(key => ({ value: key, label: PERIOD_LABELS[key] }))} />
      </div>

      <div className="sa-grid-4">
        {alerts.map(alert => {
          const tone = toneBox[alert.tone]
          return (
            <div key={alert.title} className={`flex gap-3.5 rounded-[16px] border p-4 ${tone.box}`}>
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border bg-white ${tone.icon}`}>{alert.icon}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[14px] font-bold text-[color:var(--sa-ink)]">{alert.title}</div>
                <div className="mt-0.5 text-[12.5px] leading-snug text-[color:var(--sa-muted)]">{alert.text}</div>
                <button type="button" className={`sa-link mt-2 ${tone.cta}`} onClick={() => navigate(alert.go)}>{alert.cta} <Arrow size={13} /></button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="sa-grid-6">
        <Kpi label="New sign-ups" icon={<UserPlus size={17} />} value={newSignups} foot={<><Delta text={delta(newSignups, prevSignups)} /> vs {PERIOD_LABELS[period] === 'Today' ? 'yesterday' : 'the period before'}</>} />
        <Kpi label="Active trials" icon={<Timer size={17} />} value={trials.length} foot={<><Delta text={`+${newTrials}`} /> in this period</>} />
        <Kpi label="Paying customers" icon={<Crown size={17} />} value={paying.length} foot={<><Delta text={`+${becamePaid}`} /> paid in this period</>} />
        <Kpi label="Ever paid" icon={<Percent size={17} />} value={`${trialToPaid}%`} foot="of every sign-up" />
        <Kpi label="Plan income" icon={<Trend size={17} />} value={formatBDT(income)} foot={`approved, ${PERIOD_LABELS[period].toLowerCase()}`} />
        <Kpi label="Ends in 7 days" icon={<Calendar size={17} />} value={ending.length} foot={<><SAPill tone="red" small>{ending.filter(owner => owner.planType === 'free_trial').length} trials</SAPill> <span className="ml-1">{ending.filter(owner => owner.planType !== 'free_trial').length} paid</span></>} />
      </div>

      <div className="sa-grid-2">
        <SACard>
          <SACardHead title="Where customers are" sub="Every business that has signed up, by where it stands today" />
          <div className="flex flex-col gap-3.5 px-5 pb-5">
            {stages.map(stage => {
              const pct = owners.length ? Math.round((stage.count / owners.length) * 100) : 0
              return (
                <div key={stage.label}>
                  <div className="mb-1.5 flex items-center justify-between text-[13.5px]">
                    <span className="font-semibold text-[color:var(--sa-ink)]">{stage.label}</span>
                    <span><b>{stage.count}</b> <span className="text-[color:var(--sa-muted)]">· {pct}%</span></span>
                  </div>
                  <SABar value={pct} color={stage.color} height={9} />
                </div>
              )
            })}
            {never > 0 && (
              <button type="button" className="sa-link self-start text-[#c2410c]" onClick={() => navigate('/super-admin/customers?view=never')}>
                {never} owner{never === 1 ? '' : 's'} never opened the software. They need a call. <Arrow size={13} />
              </button>
            )}
          </div>
        </SACard>

        <SACard>
          <SACardHead
            title="Sign-ups and conversions"
            sub="Last 14 days"
            actions={
              <div className="flex items-center gap-3 text-[12px] text-[color:var(--sa-muted)]">
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#c9c7dd]" />Sign-ups</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#040018]" />Became paid</span>
              </div>
            }
          />
          <div className="h-[230px] px-3 pb-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={bars} barGap={4} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="#f0f0f4" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#9ca3af' }} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#9ca3af' }} />
                <Tooltip cursor={{ fill: '#f8f8fa' }} contentStyle={{ borderRadius: 10, border: '1px solid #ececf1', fontSize: 12 }} />
                <Bar dataKey="signups" name="Sign-ups" fill="#c9c7dd" radius={[4, 4, 0, 0]} maxBarSize={14} />
                <Bar dataKey="paid" name="Became paid" fill="#040018" radius={[4, 4, 0, 0]} maxBarSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SACard>
      </div>

      <div className="sa-grid-3">
        <SACard>
          <SACardHead title="Call these businesses first" sub="Their trial ends within a week" actions={<Link to="/super-admin/customers?view=ending" className="sa-btn sa-btn-sm">See all</Link>} />
          <div className="sa-table-wrap">
            <table className="sa-table" style={{ minWidth: 620 }}>
              <thead><tr><th>Business</th><th>Trial ends</th><th>Last active</th><th className="sa-right">Contact</th></tr></thead>
              <tbody>
                {callFirst.map(({ owner }) => {
                  const wa = phoneKey(owner.phone)
                  return (
                    <tr key={owner.owner_id}>
                      <td>
                        <Link to={`/super-admin/customers/${owner.owner_id}`} className="font-bold hover:underline">{owner.business}</Link>
                        <div className="text-[12.5px] text-[color:var(--sa-muted)]">{[owner.name, owner.address].filter(part => part && part !== '-').join(' · ')}</div>
                      </td>
                      <td><EndsPill expiry={owner.expiryDate} /></td>
                      <td className="text-[color:var(--sa-ink-2)]">{owner.lastActive ? formatLastActive(owner.lastActive).replace(/^Left /, '') : 'Never'}</td>
                      <td className="sa-right">
                        <div className="inline-flex gap-1.5">
                          {owner.phone !== '-' && <a className="sa-icon-btn" href={`tel:${owner.phone}`} aria-label={`Call ${owner.business}`}><Phone size={16} /></a>}
                          {wa && <a className="sa-icon-btn text-[#16a34a]" href={`https://wa.me/88${wa}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${owner.business}`}><WhatsApp size={16} /></a>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {!loading && callFirst.length === 0 && <tr><td colSpan={4}><SAEmpty>No trial ends in the next 7 days</SAEmpty></td></tr>}
              </tbody>
            </table>
          </div>
        </SACard>

        <SACard>
          <SACardHead title="New sign-ups" sub="Today and yesterday" actions={<Link to="/super-admin/customers" className="sa-btn sa-btn-sm">Customers</Link>} />
          <div className="px-5 pb-3">
            {recent.map(owner => (
              <Link key={owner.owner_id} to={`/super-admin/customers/${owner.owner_id}`} className="flex items-center gap-3 border-b py-3 last:border-b-0" style={{ borderColor: '#f0f0f4' }}>
                <SAAvatar name={owner.business} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-bold text-[color:var(--sa-ink)]">{owner.business}</p>
                  <p className="truncate text-[12.5px] text-[color:var(--sa-muted)]">{[owner.name, owner.address].filter(part => part && part !== '-').join(' · ')}</p>
                </div>
                <div className="shrink-0 text-right">
                  {context.dups.has(owner.owner_id)
                    ? <SAPill tone="amber" small>Possible duplicate</SAPill>
                    : !owner.lastActive ? <SAPill tone="gray" small>Not opened yet</SAPill> : null}
                  <p className="mt-1 text-[12px] text-[color:var(--sa-faint)]">{friendlyWhen(owner.joinedAt)}</p>
                </div>
              </Link>
            ))}
            {!loading && recent.length === 0 && <SAEmpty>No sign-ups today or yesterday</SAEmpty>}
          </div>
        </SACard>
      </div>
    </SAPage>
  )
}

function Kpi({ label, icon, value, foot }: { label: string; icon: React.ReactNode; value: React.ReactNode; foot: React.ReactNode }) {
  return (
    <div className="sa-card" style={{ padding: '16px 16px 14px' }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-[color:var(--sa-muted)]">{label}</span>
        <span className="text-[color:var(--sa-faint)]">{icon}</span>
      </div>
      <div className="mt-3 text-[26px] font-extrabold leading-none tracking-tight text-[color:var(--sa-ink)]">{value}</div>
      <div className="mt-3 flex flex-wrap items-center gap-1 text-[12.5px] text-[color:var(--sa-muted)]">{foot}</div>
    </div>
  )
}

function Delta({ text }: { text: string }) {
  const down = text.startsWith('-')
  const zero = text === '0' || text === '+0'
  return (
    <span className={`rounded-md px-1.5 py-0.5 text-[11.5px] font-bold ${zero ? 'bg-[#f3f4f6] text-[#4b5563]' : down ? 'bg-[#fee2e2] text-[#b91c1c]' : 'bg-[#dcfce7] text-[#166534]'}`}>
      {text}
    </span>
  )
}
