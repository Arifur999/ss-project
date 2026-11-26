import React, { useEffect, useMemo, useState } from 'react'
import { PulseIcon as Activity, DownloadSimpleIcon as Download, CircleNotchIcon as Loader2, ChatTextIcon as MessageSquareText, ScalesIcon as Scale, MagnifyingGlassIcon as Search, PaperPlaneTiltIcon as Send, UploadSimpleIcon as Upload, UsersIcon as Users, XIcon as X, BookOpenIcon as BookOpen } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { supabase } from '../../lib/supabase'
import StatCard from '../../components/StatCard'
import { useLang } from '../../context/LanguageContext'
import { Link } from 'react-router-dom'
import { filterAccounts, lenderTypeLabel, loanAccounts, loanTotals, type LoanTab } from '../../lib/loanAccounts'
import { isLoanLenderTableMissing, mergeStoredAndLegacyLoanLenders, mergeStoredAndLoanLenders } from './loanFallback'
import { readSmsTemplates, type SmsTemplate } from '../../lib/smsTemplates'
import { sendSms as sendSmsApi } from '../../services/sms.services'
import { smsFailureMessage } from '../../lib/smsPermission'


export default function LoanDashboard() {
  const { formatCurr } = useLang()
  const [lenders, setLenders] = useState<any[]>([])
  const [loans, setLoans] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<LoanTab>('all')

  // SMS sending (uses saved templates from the Marketing composer)
  const [templates, setTemplates] = useState<SmsTemplate[]>([])
  const [smsOpen, setSmsOpen] = useState(false)
  const [smsTargets, setSmsTargets] = useState<{ name: string; phone: string }[]>([])
  const [smsTemplateName, setSmsTemplateName] = useState('')
  const [smsMessage, setSmsMessage] = useState('')
  const [smsSending, setSmsSending] = useState(false)

  useEffect(() => {
    loadAll()
    setTemplates(readSmsTemplates())
    const channel = supabase
      .channel('loan-dashboard-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'loans' }, loadAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'loan_lenders' }, loadAll)
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [])

  async function loadAll() {
    const [lenderRes, loanRes] = await Promise.all([
      supabase.from('loan_lenders').select('*'),
      supabase.from('loans').select('*, loan_lenders(*)').order('date', { ascending: false }).order('created_at', { ascending: false }),
    ])
    if (isLoanLenderTableMissing(lenderRes.error) || isLoanLenderTableMissing(loanRes.error)) {
      const legacyLoanRes = await supabase.from('loans').select('*').order('date', { ascending: false }).order('created_at', { ascending: false })
      const legacyLoans = legacyLoanRes.data || []
      setLoans(legacyLoans)
      setLenders(mergeStoredAndLegacyLoanLenders(legacyLoans))
      setLoading(false)
      return
    }
    setLenders(mergeStoredAndLoanLenders(lenderRes.data || []))
    setLoans(loanRes.data || [])
    setLoading(false)
  }

  const accounts = useMemo(() => loanAccounts(lenders, loans), [lenders, loans])
  const personPhone = (item: { phone?: string }) => String(item?.phone || '').trim()

  const displayed = useMemo(
    () => filterAccounts(accounts, search, tab)
      // Biggest debt first: the page is opened to decide who to pay next.
      .sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name)),
    [accounts, search, tab],
  )

  // Across every account, not the filtered slice: the cards report the shop's
  // position, which does not change because somebody typed in the search box.
  const totals = useMemo(() => loanTotals(accounts), [accounts])

  function openSmsForPerson(item: { name: string; phone?: string }) {
    const phone = personPhone(item)
    if (!phone) return toast.error(`${item.name} has no phone number`)
    setSmsTargets([{ name: item.name, phone }])
    prefillTemplate()
    setSmsOpen(true)
  }

  function openSmsForAll() {
    const targets = displayed
      .map(item => ({ name: item.name, phone: personPhone(item) }))
      .filter(target => target.phone)
    if (targets.length === 0) return toast.error('None of the listed persons have a phone number')
    setSmsTargets(targets)
    prefillTemplate()
    setSmsOpen(true)
  }

  function prefillTemplate() {
    const first = readSmsTemplates()
    setTemplates(first)
    if (first.length > 0) {
      setSmsTemplateName(first[0].name)
      setSmsMessage(first[0].message)
    } else {
      setSmsTemplateName('')
      setSmsMessage('')
    }
  }

  async function sendLoanSms() {
    const message = smsMessage.trim()
    if (!message) return toast.error('Write a message or pick a template')
    const recipients = smsTargets.map(t => t.phone).filter(Boolean)
    if (recipients.length === 0) return toast.error('No valid recipients')
    setSmsSending(true)
    try {
      const result = await sendSmsApi({ recipients, message })
      toast.success(`SMS sent to ${result.recipients} recipient${result.recipients === 1 ? '' : 's'} (${result.credits_used} credits used)`)
      setSmsOpen(false)
    } catch (error: any) {
      toast.error(smsFailureMessage(error))
    } finally {
      setSmsSending(false)
    }
  }

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin w-8 h-8 border-4 border-brand-green border-t-transparent rounded-full" /></div>

  // The site's card, with this page's tones mapped onto the ones it takes.
  // `purple` had no colour of its own here anyway - both it and `blue` were
  // the same slate.
  function DashboardCard({ title, value, subtitle, icon, tone = 'default' }: { title: string; value: string; subtitle: string; icon: React.ReactNode; tone?: 'green' | 'red' | 'blue' | 'orange' | 'purple' | 'default' }) {
    const color = tone === 'green' || tone === 'red' ? tone : 'default'
    return (
      <StatCard
        title={title}
        value={value}
        subtitle={subtitle}
        icon={icon}
        color={color}
        // Dena is money owed out, so it reads red wherever it appears.
        valueClassName={subtitle.toLowerCase().includes('dena') ? 'text-brand-red' : undefined}
      />
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden p-6">
      {/* Just the title. The date chip only ever printed today, and the Add
          button went to Bank / Person List - which is one click away in the
          menu and is where somebody adding an account already goes. */}
      <div className="mb-8 flex-shrink-0">
        <h1 className="text-2xl font-bold text-slate-900">Loan Management Dashboard</h1>
        <p className="mt-2 text-sm text-slate-500">Manage loans, track outstanding and transactions</p>
      </div>

      {/* What is left, what has gone back, what it cost, what is due now, and
          what is owed TO the shop - kept apart from what the shop owes,
          because netting the two produces a number true of nothing. */}
      <div className="mb-6 grid flex-shrink-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        <DashboardCard title="Loan Outstanding" value={formatCurr(totals.outstanding)} subtitle={`${totals.takenCount} loan${totals.takenCount === 1 ? '' : 's'} taken (Dena)`} icon={<Upload size={20} />} tone="red" />
        <DashboardCard title="Principal Repaid" value={formatCurr(totals.principalRepaid)} subtitle="Total principal paid back" icon={<Download size={20} />} tone="green" />
        <DashboardCard title="Profit / Interest Paid" value={formatCurr(totals.profit)} subtitle="Total profit or interest paid" icon={<Activity size={20} />} tone="orange" />
        <DashboardCard title="Due This Month" value={formatCurr(totals.dueThisMonth)} subtitle="Installments not yet paid" icon={<Scale size={20} />} tone="red" />
        <DashboardCard title="Loans Given (Pawna)" value={formatCurr(totals.given)} subtitle={`${totals.givenCount} loan${totals.givenCount === 1 ? '' : 's'} given`} icon={<Users size={20} />} tone="green" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        {/* Toolbar: title + search + sort + send-to-all */}
        <div className="flex flex-shrink-0 flex-col gap-3 px-2 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="font-semibold text-slate-900">Loans by Bank / Person</div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name or phone..." className="input pl-9" />
            </div>
            <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1 shadow-sm" role="tablist">
              {([
                { key: 'all', label: 'All' },
                { key: 'taken', label: 'Taken (Dena)' },
                { key: 'given', label: 'Given (Pawna)' },
              ] as const).map(option => (
                <button
                  key={option.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === option.key}
                  onClick={() => setTab(option.key)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    tab === option.key ? 'bg-slate-800 text-white' : 'text-slate-500 hover:bg-neutral-100 hover:text-slate-700'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button type="button" onClick={openSmsForAll} className="btn-primary !px-3 !py-2 text-sm" title="Send SMS to everyone in the list">
              <MessageSquareText size={16} /> Send SMS
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="table-header">
              <tr>
                <th className="px-4 py-3 text-left">Bank / Person</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Loan Amount</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Principal Repaid</th>
                <th className="px-4 py-3 text-right">Outstanding</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Profit / Interest</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Monthly Installment</th>
                <th className="px-4 py-3 text-center whitespace-nowrap">This Month</th>
                <th className="px-4 py-3 text-center">Action</th>
              </tr>
            </thead>
            <tbody>
              {displayed.map(item => {
                const phone = personPhone(item)
                return (
                  <tr key={item.id || item.name} className="border-b border-slate-100 last:border-b-0 hover:bg-white/60">
                    <td className="px-4 py-4">
                      <div className="font-medium text-slate-900">{item.name}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className={item.direction === 'given' ? 'badge-green' : 'badge-red'}>
                          {item.direction === 'given' ? 'Pawna' : 'Dena'}
                        </span>
                        <span className="badge-slate">{lenderTypeLabel(item.type)}</span>
                        {phone && <span className="text-xs text-slate-400">{phone}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-right font-semibold tabular-nums text-slate-800">{formatCurr(item.loanAmount)}</td>
                    <td className="px-4 py-4 text-right">
                      <div className="font-semibold tabular-nums text-brand-green">{formatCurr(item.principalRepaid)}</div>
                      {/* How far through the loan is, as a bar: the figure
                          alone does not say whether it is nearly over. */}
                      <div className="mt-1 flex items-center justify-end gap-2">
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-neutral-200">
                          <span className="block h-full rounded-full bg-brand-green" style={{ width: `${item.percentDone}%` }} />
                        </span>
                        <span className="text-xs text-slate-400">{Math.round(item.percentDone)}%</span>
                      </div>
                    </td>
                    <td className={`px-4 py-4 text-right font-bold tabular-nums ${item.direction === 'given' ? 'text-brand-green' : 'text-brand-red'}`}>
                      {formatCurr(item.outstanding)}
                    </td>
                    <td className="px-4 py-4 text-right font-semibold tabular-nums text-brand-orange">{formatCurr(item.profit)}</td>
                    <td className="px-4 py-4 text-right tabular-nums text-slate-700">
                      {item.monthly > 0 ? formatCurr(item.monthly) : <span className="text-slate-400">-</span>}
                    </td>
                    <td className="px-4 py-4 text-center">
                      {item.monthDone === null ? (
                        <span className="text-xs text-slate-400">No installment</span>
                      ) : (
                        <>
                          <span className={item.monthDone ? 'badge-green' : 'badge-orange'}>
                            {item.monthDone ? 'Paid' : 'Due'}
                          </span>
                          <div className="mt-1 text-[11px] text-slate-400">
                            {formatCurr(item.paidThisMonth)} of {formatCurr(item.monthly)}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-4 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <Link
                          to="/loan-management/transactions"
                          className="btn-secondary !px-3 !py-1.5 text-xs"
                          title={`Record a payment for ${item.name}`}
                        >
                          Pay
                        </Link>
                        <Link
                          to="/loan-management/ledger"
                          aria-label={`View ${item.name} ledger`}
                          title="View ledger"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:border-slate-900 hover:text-slate-900"
                        >
                          <BookOpen size={16} />
                        </Link>
                        <button
                          type="button"
                          onClick={() => openSmsForPerson(item)}
                          disabled={!phone}
                          title={phone ? `Send SMS to ${item.name}` : 'No phone number'}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:border-slate-900 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <MessageSquareText size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {displayed.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    {search ? 'No matching accounts' : 'No loans yet. Add a bank or person first.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-5 inline-flex flex-shrink-0 flex-wrap items-center gap-5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600 shadow-sm">
        <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-brand-green" />Pawna (You Receive)</span>
        <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-brand-red" />Dena (You Pay)</span>
      </div>

      {/* SMS modal */}
      {smsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 p-5">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Send SMS</h3>
                <p className="text-xs text-slate-500">{smsTargets.length} recipient{smsTargets.length === 1 ? '' : 's'}{smsTargets.length === 1 ? ` · ${smsTargets[0].name}` : ''}</p>
              </div>
              <button className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" onClick={() => setSmsOpen(false)}><X size={18} /></button>
            </div>
            <div className="space-y-3 p-5">
              <div>
                <label className="label" htmlFor="loan-dashboard-f1">Template</label>
                <select id="loan-dashboard-f1"
                  className="input"
                  value={smsTemplateName}
                  onChange={e => {
                    const name = e.target.value
                    setSmsTemplateName(name)
                    const tpl = templates.find(t => t.name === name)
                    if (tpl) setSmsMessage(tpl.message)
                  }}
                >
                  <option value="">{templates.length ? 'Select a saved template' : 'No saved templates yet'}</option>
                  {templates.map((t, i) => <option key={`${i}-${t.name}`} value={t.name}>{t.name}</option>)}
                </select>
                {templates.length === 0 && (
                  <p className="mt-1 text-xs text-slate-400">Save templates from the Marketing page (by Campaign Name) to reuse them here.</p>
                )}
              </div>
              <div>
                <label className="label" htmlFor="loan-dashboard-f2">Message</label>
                <textarea id="loan-dashboard-f2" className="input min-h-[120px] resize-none leading-6" value={smsMessage} onChange={e => setSmsMessage(e.target.value)} placeholder="Type your SMS message..." />
              </div>
              {smsTargets.length > 1 && (
                <p className="text-xs text-slate-500">Sending to: {smsTargets.slice(0, 6).map(t => t.name).join(', ')}{smsTargets.length > 6 ? ` +${smsTargets.length - 6} more` : ''}</p>
              )}
            </div>
            <div className="flex gap-3 border-t border-slate-100 p-5">
              <button className="btn-secondary flex-1 justify-center" onClick={() => setSmsOpen(false)}>Cancel</button>
              <button className="btn-primary flex-1 justify-center disabled:opacity-60" disabled={smsSending} onClick={sendLoanSms}>
                {smsSending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} {smsSending ? 'Sending...' : 'Send SMS'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
