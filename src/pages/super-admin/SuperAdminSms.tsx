import React, { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SACard, SACardHead, SAEmpty, SAHead, SAPage, SAPill, SARefresh, SATabs } from './sa/ui'
import { announceApprovalsChanged } from './sa/useApprovalCount'
import DayRangeFilter from '../../components/DayRangeFilter'
import { countByDayRange, inDayRange, type DayRange } from '../../lib/dayRange'
import { ShowMore } from '../../components/ShowMore'
import { useShowMore } from '../../lib/useShowMore'
import { CheckCircleIcon as CheckCircle2, PencilSimpleIcon as Pencil, PlusIcon as Plus, TrashIcon as Trash2, XIcon as X } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import TableScroller from '../../components/TableScroller'
import { formatBDT } from './superAdminLive'
import {
  adminCreateSmsPackage,
  adminDeleteSmsPackage,
  adminGetOtpSmsLog,
  adminSendOtpSmsTest,
  adminSetOtpSmsTemplate,
  adminGetSmsBalance,
  adminGetSmsPackages,
  adminGetSmsPurchases,
  adminUpdateSmsPackage,
  adminUpdateSmsPurchase,
  type OtpSmsLog,
  type OtpSmsTestResult,
  type SmsPackage,
  type SmsPurchase,
} from '../../services/sms.services'
import { NoValue } from '../../components/CellValue'

type PackageForm = { id?: string; name: string; sms_count: string; price: string; active: boolean }
const emptyForm: PackageForm = { name: '', sms_count: '', price: '', active: true }

/**
 * Below this, say so loudly.
 *
 * There is no cheaper warning available: MRAM's getBalance answers a taka
 * figure and nothing about the per-SMS rate, so the number of messages left
 * cannot be worked out here. 500 taka is a few hundred messages at any BD
 * rate - enough runway to top up before a shop finds out for us.
 */
const LOW_GATEWAY_BALANCE = 500

const gatewayBalanceLow = (balance: number | null) => balance != null && balance < LOW_GATEWAY_BALANCE

/**
 * What the gateway figure actually means, said on the card.
 *
 * MRAM answers in TAKA. This card used to print it bare - "152.3" - in a row
 * beside "Credits sold" and "Pending purchases", which are counts. So an
 * account with a hundred and fifty taka of credit left read as an account with
 * a hundred and fifty messages left, and a send failing with "Gateway balance
 * insufficient" looked like a bug rather than an empty account.
 *
 * It is also the platform's money, not any one shop's: a shop's wallet is a
 * counter in our own database, and this is the account the server's API key
 * names. The two run out independently.
 */
function gatewayBalanceNote(state: { balance: number | null; raw: string } | null) {
  if (!state) return 'Could not reach the gateway'
  if (state.balance != null) {
    return gatewayBalanceLow(state.balance)
      ? 'Low - top up at msg.mram.com.bd, sends fail at zero'
      : 'Taka left with MRAM, not a message count'
  }
  // Three different silences, and they were all one blank card before. Saying
  // "no key" when MRAM in fact replied sends whoever is debugging to the env
  // file for an hour over an answer we simply could not read.
  if (state.raw === 'not configured') return 'MRAM_API_KEY is not set on the server'
  if (state.raw) return `Gateway answered: ${state.raw.slice(0, 60)}`
  return 'The gateway did not answer'
}

type SmsTab = 'packages' | 'purchases' | 'gateway' | 'codes'

export default function SuperAdminSms() {
  const [params, setParams] = useSearchParams()
  const [packages, setPackages] = useState<SmsPackage[]>([])
  const [purchases, setPurchases] = useState<SmsPurchase[]>([])
  const [purchasedOn, setPurchasedOn] = useState<DayRange>('all')
  const shownPurchases = purchases.filter(purchase => inDayRange(purchase.created_at, purchasedOn))
  const morePurchases = useShowMore(shownPurchases)
  const [balance, setBalance] = useState<{ balance: number | null; raw: string } | null>(null)
  const [otpLog, setOtpLog] = useState<OtpSmsLog | null>(null)
  const [loading, setLoading] = useState(true)
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<PackageForm>(emptyForm)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadAll()
  }, [])

  async function loadAll() {
    setLoading(true)
    try {
      const [pkgs, purs] = await Promise.all([adminGetSmsPackages(), adminGetSmsPurchases()])
      setPackages(pkgs || [])
      setPurchases(purs || [])
    } catch (error: any) {
      toast.error(error.message || 'Failed to load SMS data')
    } finally {
      setLoading(false)
    }
    // Balance is best-effort - the gateway may be unconfigured in dev.
    adminGetSmsBalance().then(setBalance).catch(() => setBalance(null))
    // Also best-effort: the rest of the page must still load on a server that
    // predates this list.
    adminGetOtpSmsLog().then(setOtpLog).catch(() => setOtpLog(null))
  }

  function openCreate() {
    setForm(emptyForm)
    setFormOpen(true)
  }

  function openEdit(pkg: SmsPackage) {
    setForm({ id: pkg.id, name: pkg.name, sms_count: String(pkg.sms_count), price: String(Number(pkg.price)), active: pkg.active })
    setFormOpen(true)
  }

  async function savePackage() {
    const smsCount = Number(form.sms_count)
    const price = Number(form.price)
    if (!form.name.trim()) return toast.error('Enter a package name')
    if (!Number.isFinite(smsCount) || smsCount <= 0) return toast.error('Enter a valid SMS count')
    if (!Number.isFinite(price) || price < 0) return toast.error('Enter a valid price')
    setSaving(true)
    try {
      if (form.id) {
        await adminUpdateSmsPackage(form.id, { name: form.name.trim(), sms_count: smsCount, price, active: form.active })
        toast.success('Package updated')
      } else {
        await adminCreateSmsPackage({ name: form.name.trim(), sms_count: smsCount, price, active: form.active })
        toast.success('Package created')
      }
      setFormOpen(false)
      await loadAll()
    } catch (error: any) {
      toast.error(error.message || 'Failed to save package')
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(pkg: SmsPackage) {
    try {
      await adminUpdateSmsPackage(pkg.id, { active: !pkg.active })
      await loadAll()
    } catch (error: any) {
      toast.error(error.message || 'Failed to update package')
    }
  }

  async function removePackage(pkg: SmsPackage) {
    if (!window.confirm(`Delete package "${pkg.name}"? Existing purchases keep their record.`)) return
    try {
      await adminDeleteSmsPackage(pkg.id)
      toast.success('Package deleted')
      await loadAll()
    } catch (error: any) {
      toast.error(error.message || 'Failed to delete package')
    }
  }

  async function markPurchase(id: string, statusValue: 'paid' | 'rejected') {
    setUpdatingId(id)
    try {
      await adminUpdateSmsPurchase(id, statusValue)
      announceApprovalsChanged()
      toast.success(statusValue === 'paid' ? 'Approved - credits added to wallet' : 'Purchase rejected')
      await loadAll()
    } catch (error: any) {
      toast.error(error.message || 'Failed to update purchase')
    } finally {
      setUpdatingId(null)
    }
  }

  const pendingCount = purchases.filter(p => p.status === 'pending').length
  const soldCredits = purchases.filter(p => p.status === 'paid').reduce((s, p) => s + p.sms_count, 0)
  const revenue = purchases.filter(p => p.status === 'paid').reduce((s, p) => s + Number(p.amount), 0)

  const tabParam = params.get('tab')
  const tab: SmsTab = tabParam === 'purchases' || tabParam === 'gateway' || tabParam === 'codes' ? tabParam : 'packages'
  function pickTab(next: SmsTab) {
    const nextParams = new URLSearchParams(params)
    if (next === 'packages') nextParams.delete('tab')
    else nextParams.set('tab', next)
    setParams(nextParams, { replace: true })
  }
  const lowBalance = gatewayBalanceLow(balance?.balance ?? null)

  return (
    <SAPage>
      <SAHead
        title="SMS"
        sub="Packages owners buy, their purchases, the gateway and sign-in codes"
        actions={<SARefresh onClick={loadAll} busy={loading} />}
      />

      <div className="sa-grid-4">
        <div className="sa-card" style={{ padding: 16, borderColor: lowBalance ? '#fecaca' : undefined }}>
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-[color:var(--sa-muted)]">Gateway balance</span>
            {lowBalance && <SAPill tone="red" small>Low</SAPill>}
          </div>
          <div className={`mt-2.5 text-[26px] font-extrabold leading-none ${lowBalance ? 'text-[#b91c1c]' : 'text-[color:var(--sa-ink)]'}`}>
            {balance?.balance != null ? formatBDT(balance.balance) : <NoValue />}
          </div>
          <p className="mt-2.5 text-[12.5px] text-[color:var(--sa-muted)]">{gatewayBalanceNote(balance)}</p>
        </div>
        <div className="sa-card" style={{ padding: 16 }}>
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-[color:var(--sa-muted)]">Waiting purchases</span>
            {pendingCount > 0 && <SAPill tone="orange" small>Action</SAPill>}
          </div>
          <div className="mt-2.5 text-[26px] font-extrabold leading-none text-[color:var(--sa-ink)]">{pendingCount}</div>
          <p className="mt-2.5 text-[12.5px] text-[color:var(--sa-muted)]">Owners paid by bKash, credits not added yet</p>
          {pendingCount > 0 && <button type="button" className="sa-link mt-1.5 text-[#c2410c]" onClick={() => pickTab('purchases')}>Review</button>}
        </div>
        <div className="sa-card" style={{ padding: 16 }}>
          <span className="text-[12.5px] font-semibold text-[color:var(--sa-muted)]">Credits sold</span>
          <div className="mt-2.5 text-[26px] font-extrabold leading-none text-[color:var(--sa-ink)]">{soldCredits.toLocaleString('en-US')}</div>
          <p className="mt-2.5 text-[12.5px] text-[color:var(--sa-muted)]">On approved purchases</p>
        </div>
        <div className="sa-card" style={{ padding: 16 }}>
          <span className="text-[12.5px] font-semibold text-[color:var(--sa-muted)]">SMS revenue</span>
          <div className="mt-2.5 text-[26px] font-extrabold leading-none text-[color:var(--sa-ink)]">{formatBDT(revenue)}</div>
          <p className="mt-2.5 text-[12.5px] text-[color:var(--sa-muted)]">From approved packs</p>
        </div>
      </div>

      <SATabs
        label="SMS"
        value={tab}
        onChange={pickTab}
        options={[
          { value: 'packages', label: 'Packages' },
          { value: 'purchases', label: 'Purchases', count: pendingCount },
          { value: 'gateway', label: 'Gateway & delivery' },
          { value: 'codes', label: 'Sign-in codes' },
        ]}
      />

      {tab === 'packages' && (
        <SACard>
          <SACardHead
            title="Packages owners can buy"
            sub="Owners see the visible packages on their Buy SMS page"
            actions={<button type="button" className="sa-btn-dark" onClick={openCreate}><Plus size={16} /> Add package</button>}
          />
          <div className="sa-table-wrap">
            <table className="sa-table" style={{ minWidth: 760 }}>
              <thead><tr><th>Package</th><th>Credits</th><th>Price</th><th>Status</th><th className="sa-right">Actions</th></tr></thead>
              <tbody>
                {packages.map(pkg => (
                  <tr key={pkg.id} style={{ opacity: pkg.active ? 1 : 0.6 }}>
                    <td className="font-bold">{pkg.name}</td>
                    <td><b>{pkg.sms_count.toLocaleString('en-US')}</b><div className="text-[12px] text-[color:var(--sa-muted)]">SMS credits</div></td>
                    <td>
                      <b className="text-[#16a34a]">{formatBDT(Number(pkg.price))}</b>
                      <div className="text-[12px] text-[color:var(--sa-muted)]">{pkg.sms_count > 0 ? `${formatBDT(Number(pkg.price) / pkg.sms_count)} per SMS` : ''}</div>
                    </td>
                    <td>{pkg.active ? <SAPill tone="green">Visible</SAPill> : <SAPill tone="gray">Hidden</SAPill>}</td>
                    <td className="sa-right">
                      <div className="inline-flex gap-1.5">
                        <button type="button" className="sa-btn sa-btn-sm" onClick={() => openEdit(pkg)}><Pencil size={13} /> Edit</button>
                        <button type="button" className="sa-btn sa-btn-sm" onClick={() => toggleActive(pkg)}>{pkg.active ? 'Hide' : 'Show'}</button>
                        <button type="button" className="sa-btn-danger sa-btn-sm" onClick={() => removePackage(pkg)} aria-label={`Delete ${pkg.name}`}><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!loading && packages.length === 0 && <tr><td colSpan={5}><SAEmpty>No packages yet. Add one to start selling SMS credits.</SAEmpty></td></tr>}
                {loading && packages.length === 0 && <tr><td colSpan={5}><SAEmpty>Loading...</SAEmpty></td></tr>}
              </tbody>
            </table>
          </div>
        </SACard>
      )}

      {tab === 'purchases' && (
      <SACard>
        <SACardHead
          title="Purchases"
          sub="Approve here or in Approvals - both add the credits the same way"
          actions={<DayRangeFilter label="Date" value={purchasedOn} onChange={setPurchasedOn} counts={countByDayRange(purchases, purchase => purchase.created_at)} />}
        />
        <div className="sa-table-wrap">
          <table className="sa-table" style={{ minWidth: 1000 }}>
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Owner</th>
                <th>Package</th>
                <th className="sa-right">Credits</th>
                <th>bKash sender</th>
                <th>TrxID</th>
                <th>Status</th>
                <th className="sa-right">Amount</th>
                <th className="sa-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr><td colSpan={9}><SAEmpty>Loading purchases...</SAEmpty></td></tr>
              )}
              {!loading && shownPurchases.length === 0 && (
                <tr><td colSpan={9}><SAEmpty>{purchases.length === 0 ? 'No SMS purchases yet' : 'No purchases in this period'}</SAEmpty></td></tr>
              )}
              {!loading && morePurchases.visible.map(p => (
                <tr key={p.id}>
                  <td className="font-semibold">{p.invoice_no || p.id}</td>
                  <td>
                    {p.owner_id ? <Link to={`/super-admin/customers/${p.owner_id}`} className="hover:underline">{p.owner_name || p.owner_email || '-'}</Link> : (p.owner_name || p.owner_email || <NoValue />)}
                  </td>
                  <td>{p.package_name || <NoValue />}</td>
                  <td className="sa-right tabular-nums">{p.sms_count.toLocaleString('en-US')}</td>
                  <td>{p.sender_number || <NoValue />}</td>
                  <td className="font-mono text-[12.5px] font-bold">{p.trx_id || <NoValue />}</td>
                  <td>{p.status === 'paid' ? <SAPill tone="green">Approved</SAPill> : p.status === 'pending' ? <SAPill tone="amber">Waiting</SAPill> : <SAPill tone="red">Rejected</SAPill>}</td>
                  <td className="sa-right font-bold tabular-nums">{formatBDT(Number(p.amount))}</td>
                  <td className="sa-right">
                    {p.status === 'pending' ? (
                      <div className="inline-flex justify-end gap-1.5">
                        <button type="button" className="sa-btn-danger sa-btn-sm" disabled={updatingId === p.id} onClick={() => markPurchase(p.id, 'rejected')}>Reject</button>
                        <button type="button" className="sa-btn-dark sa-btn-sm" disabled={updatingId === p.id} onClick={() => markPurchase(p.id, 'paid')}>Approve</button>
                      </div>
                    ) : (
                      <NoValue />
                    )}
                  </td>
                </tr>
              ))}
              {!loading && <ShowMore colSpan={9} remaining={morePurchases.remaining} step={morePurchases.step} onClick={morePurchases.showMore} />}
            </tbody>
          </table>
        </div>
      </SACard>
      )}

      {tab === 'gateway' && (
        <SACard>
          <SACardHead title="Gateway (MRAM)" sub="Every SMS the platform sends is paid from this balance: sign-in codes and the messages shops send their customers" />
          <div className="grid grid-cols-1 gap-4 border-t px-5 py-5 sm:grid-cols-2" style={{ borderColor: '#f0f0f4' }}>
            <div className="rounded-[14px] bg-[#f8f8fa] p-4">
              <p className="text-[12.5px] font-semibold text-[color:var(--sa-muted)]">Balance</p>
              <p className={`mt-1 text-[28px] font-extrabold ${lowBalance ? 'text-[#b91c1c]' : 'text-[color:var(--sa-ink)]'}`}>{balance?.balance != null ? formatBDT(balance.balance) : '-'}</p>
              <p className="mt-1 text-[12.5px] text-[color:var(--sa-muted)]">{gatewayBalanceNote(balance)}</p>
            </div>
            <div className="text-[13.5px] leading-relaxed text-[color:var(--sa-ink-2)]">
              <p>Top up at <b>msg.mram.com.bd</b>. When the balance runs out, sign-in codes go to the owner's email instead, so nobody is locked out, but shops cannot send SMS to their customers until it is topped up.</p>
              {otpLog && <button type="button" className="sa-link mt-3 text-[color:var(--sa-ink)]" onClick={() => pickTab('codes')}>See the sign-in code delivery log</button>}
            </div>
          </div>
        </SACard>
      )}

      {tab === 'codes' && (otpLog ? <OtpSmsPanel log={otpLog} onChange={setOtpLog} /> : <SACard pad><SAEmpty>Loading the sign-in code log...</SAEmpty></SACard>)}

      {/* Package add / edit modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 p-5">
              <h3 className="text-lg font-bold text-slate-900">{form.id ? 'Edit Package' : 'New Package'}</h3>
              <button className="rounded-lg p-2 text-slate-400 hover:bg-slate-100" onClick={() => setFormOpen(false)}><X size={18} /></button>
            </div>
            <div className="space-y-3 p-5">
              <div>
                <label className="label" htmlFor="super-admin-sms-f1">Package name</label>
                <input id="super-admin-sms-f1" className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="e.g. Starter Pack" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label" htmlFor="super-admin-sms-f2">SMS count</label>
                  <input id="super-admin-sms-f2" className="input" type="number" value={form.sms_count} onChange={e => setForm({ ...form, sms_count: e.target.value })} placeholder="500" />
                </div>
                <div>
                  <label className="label" htmlFor="super-admin-sms-f3">Price (Tk)</label>
                  <input id="super-admin-sms-f3" className="input" type="number" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} placeholder="400" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input type="checkbox" checked={form.active} onChange={e => setForm({ ...form, active: e.target.checked })} className="h-4 w-4 rounded border-slate-300 accent-slate-900" />
                Active (visible to owners)
              </label>
            </div>
            <div className="flex gap-3 border-t border-slate-100 p-5">
              <button className="btn-secondary flex-1 justify-center" onClick={() => setFormOpen(false)}>Cancel</button>
              <button className="btn-primary flex-1 justify-center disabled:opacity-60" disabled={saving} onClick={savePackage}>
                <CheckCircle2 size={16} /> {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </SAPage>
  )
}

/**
 * Sign-in codes sent by SMS.
 *
 * These are paid for from the gateway balance above, and when one cannot be
 * sent the code goes to the account's email instead - right for the person
 * signing in, invisible from here. So the failures are listed with what the
 * gateway actually said.
 *
 * The wording is editable here too, with a test send, because it is not ours
 * alone to decide: the gateway runs every message past a content filter, and
 * its first answer to the built-in wording was "SPAM detected". Which text it
 * accepts - or which template it has approved for the account - can only be
 * found by asking it, so this is where it is asked.
 */
function OtpSmsPanel({ log, onChange }: { log: OtpSmsLog; onChange: (log: OtpSmsLog) => void }) {
  const [wording, setWording] = useState(log.template || log.default_template)
  const [testPhone, setTestPhone] = useState('')
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<OtpSmsTestResult | null>(null)
  // Real codes go out as "transactional". The other route is offered for the
  // test only, to find out whether the route is what the gateway objects to.
  const [testLabel, setTestLabel] = useState<'transactional' | 'promotional'>('transactional')
  // The attempts, a tab at a time: what went, and what was refused. Five rows
  // each, with more on request - the list had become a wall of one day's
  // refusals with the sends that mattered somewhere underneath.
  const [tab, setTab] = useState<'sent' | 'failed'>('sent')
  const [logDay, setLogDay] = useState<DayRange>('all')
  const dayRows = log.recent.filter(row => inDayRange(row.created_at, logDay))
  const sentRows = dayRows.filter(row => row.success)
  const failedRows = dayRows.filter(row => !row.success)
  const tabRows = tab === 'sent' ? sentRows : failedRows
  const moreRows = useShowMore(tabRows, 5)

  const lastFailure = log.recent.find(row => !row.success)
  const lastWasFailure = log.recent[0] ? !log.recent[0].success : false
  const saved = log.template || log.default_template
  const dirty = wording.trim() !== saved.trim()
  const usingDefault = !log.template

  const advice = !log.gateway_configured
    ? 'The SMS gateway is not set up on the server (MRAM_API_KEY / MRAM_SENDER_ID are missing), so every sign-in code goes by email.'
    : lastWasFailure && lastFailure
      ? `The latest code could not be sent by SMS and went by email instead. The gateway said: "${lastFailure.error || 'no reason given'}".`
      : log.recent.length === 0
        ? 'No sign-in code has been sent by SMS yet.'
        : 'Sign-in codes are going out by SMS.'

  // What the text in the box would look like on a phone, and what it costs.
  const sample = wording.replace(/{{\s*code\s*}}/g, '123456').replace(/{{\s*minutes\s*}}/g, '5').replace(/{{\s*app\s*}}/g, 'Furnify')
  const unicode = Array.from(sample).some(char => char.charCodeAt(0) > 127)
  const parts = sample.length <= (unicode ? 70 : 160) ? 1 : Math.ceil(sample.length / (unicode ? 67 : 153))
  const hasCode = /{{\s*code\s*}}/.test(wording)

  async function save(next: string) {
    setSaving(true)
    try {
      const updated = await adminSetOtpSmsTemplate(next)
      onChange(updated)
      setWording(updated.template || updated.default_template)
      toast.success('Wording saved')
    } catch (error: any) {
      toast.error(error.message || 'Could not save the wording')
    } finally {
      setSaving(false)
    }
  }

  async function sendTest() {
    if (!testPhone.trim()) return toast.error('Enter a phone number to send the test to')
    setTesting(true)
    setTestResult(null)
    try {
      // The text in the box, saved or not - so a wording can be tried first.
      const result = await adminSendOtpSmsTest(testPhone.trim(), wording.trim(), testLabel)
      setTestResult(result)
      adminGetOtpSmsLog().then(onChange).catch(() => undefined)
    } catch (error: any) {
      toast.error(error.message || 'Could not send the test')
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="card mb-6 p-0">
      <div className="border-b border-slate-100 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">Sign-in codes by SMS</h2>
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            <span className="badge-green">Sent today: {log.sent_today}</span>
            <span className={log.failed_today > 0 ? 'badge-red' : 'badge-green'}>Failed today: {log.failed_today}</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">Last 7 days: {log.sent_7_days} sent, {log.failed_7_days} failed</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">Daily cap: {log.daily_cap}</span>
          </div>
        </div>
        <p className={`mt-2 text-sm ${!log.gateway_configured || lastWasFailure ? 'font-semibold text-brand-red' : 'text-slate-500'}`}>{advice}</p>
        <p className="mt-1 text-xs text-slate-400">
          Paid from the gateway balance, not from any shop's SMS credits. When a code cannot be sent by SMS it goes to the account's email, so nobody is locked out.
        </p>
      </div>

      {/* The wording, and a way to ask the gateway whether it will carry it. */}
      <div className="grid gap-4 border-b border-slate-100 p-4 lg:grid-cols-2">
        <div>
          <label className="label" htmlFor="otp-sms-wording">Message wording</label>
          <textarea
            id="otp-sms-wording"
            value={wording}
            onChange={event => setWording(event.target.value)}
            rows={3}
            maxLength={400}
            className="input min-h-[84px] resize-y"
          />
          <p className="mt-1 text-xs text-slate-500">
            Write <code className="rounded bg-slate-100 px-1">{'{{code}}'}</code> where the 6-digit code goes. Also available:{' '}
            <code className="rounded bg-slate-100 px-1">{'{{minutes}}'}</code> and <code className="rounded bg-slate-100 px-1">{'{{app}}'}</code>.
            If the gateway approved a template for you, type it here exactly as approved.
          </p>
          <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">On the phone:</span> {sample || '-'}
            <div className={`mt-1 font-semibold ${parts > 1 ? 'text-brand-red' : 'text-slate-500'}`}>
              {sample.length} characters, {unicode ? 'unicode (Bangla)' : 'plain text'} - billed as {parts} SMS{parts > 1 ? ' each time' : ''}
            </div>
          </div>
          {!hasCode && <p className="mt-1 text-xs font-semibold text-brand-red">The message must contain {'{{code}}'}.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary !px-3 !py-1.5 text-sm" disabled={saving || !dirty || !hasCode} onClick={() => save(wording.trim())}>
              {saving ? 'Saving...' : 'Save wording'}
            </button>
            {!usingDefault && (
              <button className="btn-secondary !px-3 !py-1.5 text-sm" disabled={saving} onClick={() => save('')}>
                Back to the built-in wording
              </button>
            )}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="otp-sms-test-phone">Send a test to</label>
          <div className="flex gap-2">
            <input
              id="otp-sms-test-phone"
              type="tel"
              value={testPhone}
              onChange={event => setTestPhone(event.target.value)}
              placeholder="01XXXXXXXXX"
              className="input"
            />
            <select
              value={testLabel}
              onChange={event => setTestLabel(event.target.value as 'transactional' | 'promotional')}
              className="input !w-auto shrink-0"
              aria-label="Gateway route for the test"
            >
              <option value="transactional">Transactional</option>
              <option value="promotional">Promotional</option>
            </select>
            <button className="btn-secondary shrink-0 !px-3 !py-1.5 text-sm" disabled={testing || !wording.trim()} onClick={sendTest}>
              {testing ? 'Sending...' : 'Send test SMS'}
            </button>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Sends the text in the box - saved or not - with the code 123456, which opens nothing. Costs one SMS when the gateway accepts it.
            A test may be any text, even with no {'{{code}}'} in it: if a plain "Hello from Furnify" is refused too, the gateway is objecting to
            the account, not to the wording. Real codes always go out as Transactional.
          </p>
          {testResult && (
            <div className={`mt-3 rounded-xl px-3 py-2 text-sm ${testResult.success ? 'bg-green-50 text-brand-green' : 'bg-red-50 text-brand-red'}`}>
              <p className="font-bold">
                {testResult.success ? 'The gateway accepted it. Check the phone, then save this wording.' : `The gateway refused it: ${testResult.error || 'no reason given'}`}
              </p>
              {testResult.raw && <p className="mt-1 break-all text-xs opacity-80">Gateway reply: {testResult.raw}</p>}
            </div>
          )}
        </div>
      </div>

      {log.recent.length > 0 && (
        <>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          {([['sent', 'Sent', sentRows.length], ['failed', 'Failed', failedRows.length]] as const).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                tab === key ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {label} ({count})
            </button>
          ))}
          <span className="ml-auto">
            <DayRangeFilter label="Date" value={logDay} onChange={setLogDay} counts={countByDayRange(log.recent, row => row.created_at)} />
          </span>
        </div>
        <TableScroller>
          <table className="w-full text-sm">
            <thead>
              <tr className="table-header">
                <th className="px-4 py-2.5 text-left">When</th>
                <th className="px-4 py-2.5 text-left">Number</th>
                <th className="px-4 py-2.5 text-left">For</th>
                <th className="px-4 py-2.5 text-left">Result</th>
              </tr>
            </thead>
            <tbody>
              {tabRows.length === 0 && (
                <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">{tab === 'sent' ? 'Nothing has been sent by SMS yet' : 'Nothing has failed'}</td></tr>
              )}
              {moreRows.visible.map(row => (
                <tr key={row.id} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-4 py-2 text-slate-600">{new Date(row.created_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  <td className="whitespace-nowrap px-4 py-2 font-medium tracking-wide text-slate-800">{row.phone}</td>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-600">{OTP_PURPOSE_LABELS[row.purpose] || row.purpose}</td>
                  <td className="px-4 py-2">
                    {row.success
                      ? <span className="badge-green">Sent</span>
                      : <span className="font-medium text-brand-red">Failed - {row.error || 'no reason given'}</span>}
                  </td>
                </tr>
              ))}
              <ShowMore colSpan={4} remaining={moreRows.remaining} step={moreRows.step} onClick={moreRows.showMore} />
            </tbody>
          </table>
        </TableScroller>
        </>
      )}
    </div>
  )
}

const OTP_PURPOSE_LABELS: Record<string, string> = {
  login: 'Sign-in',
  password_step: 'Registration / two-step',
  reset_password: 'Password reset',
  change_phone: 'Changing number',
  test: 'Test message',
}
