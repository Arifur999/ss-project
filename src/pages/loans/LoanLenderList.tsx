import React, { useEffect, useState } from 'react'
import { PlusIcon as Plus, FloppyDiskIcon as Save, PencilSimpleIcon as Pencil, TrashIcon as Trash2, BuildingsIcon as Building2, UserCircleIcon as UserCircle } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import Modal from '../../components/Modal'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useLang } from '../../context/LanguageContext'
import { confirmAction } from '../../components/ConfirmDialog'
import { deleteStoredLoanLender, isLoanLenderTableMissing, mergeStoredAndLegacyLoanLenders, mergeStoredAndLoanLenders, migrateStoredLoanLenders, saveStoredLoanLender } from './loanFallback'
import { addRecycleItem } from '../../lib/recycleBin'
import { isValidBdPhone, INVALID_PHONE_MESSAGE } from '../../lib/phone'
import { formatDate, todayISO } from '../../lib/utils'
import { buildLoanAccountSms } from '../../lib/smsTemplates'
import { sendSms } from '../../services/sms.services'
import { smsFailureMessage } from '../../lib/smsPermission'
import { NoValue } from '../../components/CellValue'
import { lenderTypeLabel } from '../../lib/loanAccounts'

type LenderValidationErrors = Partial<Record<'name' | 'phone', string>>

const REQUIRED_FIELD_MESSAGE = 'This field is required!'
// Remembered per browser, like the other two SMS switches. Default off: every
// message costs credits, and a shop that texts nobody should not have to turn
// it off on each account.
const SMS_ACCOUNT_KEY = 'loan_account_sms_v1'

const LINKED_LENDER_DELETE_MESSAGE = 'This profile cannot be deleted because they have existing transaction history. Please clear or void the transactions first!'

export default function LoanLenderList() {
  const { formatCurr } = useLang()
  const { user, profile } = useAuth()
  const [lenders, setLenders] = useState<any[]>([])
  const [usingFallback, setUsingFallback] = useState(false)
  const [showModal, setShowModal] = useState(false)
  const [editItem, setEditItem] = useState<any>(null)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState<LenderValidationErrors>({})
  const [business, setBusiness] = useState<any>(null)
  const [smsWelcome, setSmsWelcome] = useState(() => localStorage.getItem(SMS_ACCOUNT_KEY) === '1')
  const [form, setForm] = useState({
    name: '',
    phone: '',
    address: '',
    lender_type: 'bank',
    // Which way the money went. The design asks this first, because every
    // other word on the page - dena or pawna, repaid or lent - follows it.
    direction: 'taken',
    loan_date: todayISO(),
    loan_amount: 0,
    interest_rate: 0,
    monthly_amount: 0,
    notes: '',
    is_active: true,
  })

  useEffect(() => { loadAll() }, [])

  async function loadAll() {
    const ownerId = profile?.owner_id || user?.id
    // The name and helpline the welcome SMS carries. Awaited with the rest
    // rather than raced: a lender saved in the first second after the page
    // opens would otherwise text out the fallback name.
    const businessRes = await supabase.from('business_settings').select('name_bn, name_en, phone').maybeSingle()
    setBusiness(businessRes.data || null)
    const lenderRes = await supabase.from('loan_lenders').select('*').order('created_at', { ascending: false })
    if (isLoanLenderTableMissing(lenderRes.error)) {
      const legacyLoanRes = await supabase.from('loans').select('*').order('created_at', { ascending: false })
      setUsingFallback(true)
      setLenders(mergeStoredAndLegacyLoanLenders(legacyLoanRes.data || []))
      return
    }
    if (lenderRes.error) toast.error(lenderRes.error.message)

    // The table answered, so anything still in this browser from when the
    // fallback was live is a real lender that never reached the server. Push this
    // owner's rows up and re-read. Rows stored against another owner_id are left
    // alone - the storage key is shared across accounts on one browser.
    let lenderRows = lenderRes.data || []
    if (!lenderRes.error) {
      const pushed = await migrateStoredLoanLenders(ownerId)
      if (pushed > 0) {
        const retry = await supabase.from('loan_lenders').select('*').order('created_at', { ascending: false })
        if (!retry.error) lenderRows = retry.data || []
        toast.success(`Moved ${pushed} bank / person saved on this device up to your account`)
      }
    }

    setLenders(mergeStoredAndLoanLenders(lenderRows))
    setUsingFallback(false)
  }

  function openModal(item?: any) {
    setEditItem(item || null)
    setForm(item ? {
      name: item.name || '',
      phone: item.phone || '',
      address: item.address || '',
      lender_type: item.lender_type || 'bank',
      direction: item.direction === 'given' ? 'given' : 'taken',
      // Accounts opened before the loan fields existed carry the date and the
      // amount on the opening columns; fall back to those rather than showing
      // an empty form over data that is plainly there.
      loan_date: String(item.loan_date || item.opening_date || '').slice(0, 10) || todayISO(),
      loan_amount: Number(item.loan_amount || 0) || Math.abs(Number(item.opening_balance || 0)),
      interest_rate: Number(item.interest_rate || 0),
      monthly_amount: Number(item.monthly_amount || 0),
      notes: item.notes || '',
      is_active: item.is_active !== false,
    } : {
    name: '',
    phone: '',
    address: '',
    lender_type: 'bank',
    // Which way the money went. The design asks this first, because every
    // other word on the page - dena or pawna, repaid or lent - follows it.
    direction: 'taken',
    loan_date: todayISO(),
    loan_amount: 0,
    interest_rate: 0,
    monthly_amount: 0,
    notes: '',
    is_active: true,
  })
    setErrors({})
    setShowModal(true)
  }

  function resetForm() {
    setShowModal(false)
    setEditItem(null)
    setErrors({})
    setForm({
    name: '',
    phone: '',
    address: '',
    lender_type: 'bank',
    // Which way the money went. The design asks this first, because every
    // other word on the page - dena or pawna, repaid or lent - follows it.
    direction: 'taken',
    loan_date: todayISO(),
    loan_amount: 0,
    interest_rate: 0,
    monthly_amount: 0,
    notes: '',
    is_active: true,
  })
  }

  /**
   * Text a new account holder the balance it opens on.
   *
   * Only on creation: an edit is bookkeeping, and texting somebody every time
   * their address is corrected would be noise they pay for. Fired after the
   * save, and a failure here never reports the save as failed - the account is
   * on the books either way.
   */
  async function textWelcome(lender: any, principal: number) {
    if (!smsWelcome || editItem) return

    const phone = String(lender?.phone || '').trim()
    if (!isValidBdPhone(phone)) {
      toast.error('Welcome SMS skipped - no valid phone number on this account')
      return
    }

    try {
      await sendSms({
        recipients: [phone],
        message: buildLoanAccountSms({
          // The shop's own name, not the software's: this lands on a customer's
          // phone and they know who they deal with.
          businessName: business?.name_en || business?.name_bn || 'Furnify',
          businessPhone: business?.phone || '',
          customerName: String(lender?.name || '').trim() || 'Client',
          principal,
        }),
      })
      toast.success('Welcome SMS sent')
    } catch (error: any) {
      toast.error(smsFailureMessage(error, 'Bank / Person saved'))
    }
  }

  const requiredLabel = (label: string) => (
    <>
      {label} <span className="text-brand-red">*</span>
    </>
  )

  const inputClass = (field: keyof LenderValidationErrors) =>
    `input ${errors[field] ? 'border-red-500 focus:ring-red-500' : ''}`

  const clearError = (field: keyof LenderValidationErrors) => {
    if (!errors[field]) return
    setErrors(current => {
      const next = { ...current }
      delete next[field]
      return next
    })
  }

  function removeMissingColumn(payload: any, error?: { message?: string } | null) {
    const match = error?.message?.match(/'([^']+)' column|column "([^"]+)"/i)
    const column = match?.[1] || match?.[2]
    if (!column || !(column in payload)) return payload
    const next = { ...payload }
    delete next[column]
    return next
  }

  function isUuid(value: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  }

  function isLocalOnlyLender(item: any) {
    const id = String(item?.id || '')
    return !id || id.startsWith('local:') || id.startsWith('legacy:') || !isUuid(id)
  }

  function isValidationSchemaError(error: any) {
    const message = String(error?.message || '').toLowerCase()
    return (
      message.includes('invalid input syntax for type uuid') ||
      message.includes('column') ||
      message.includes('schema cache') ||
      message.includes('relationship') ||
      message.includes('loans')
    )
  }

  async function saveToSupabase(payload: any) {
    const runSave = (nextPayload: any) => editItem
      ? supabase.from('loan_lenders').update(nextPayload).eq('id', editItem.id).select().maybeSingle()
      : supabase.from('loan_lenders').insert(nextPayload).select().maybeSingle()

    let activePayload = payload
    let result = await runSave(activePayload)

    for (let attempt = 0; result.error && attempt < 2; attempt += 1) {
      const nextPayload = removeMissingColumn(activePayload, result.error)
      if (nextPayload === activePayload) break
      activePayload = nextPayload
      result = await runSave(activePayload)
    }

    return result
  }

  async function save() {
    if (saving) return
    const ownerId = profile?.owner_id || user?.id
    const loanAmount = Math.abs(Number(form.loan_amount || 0))
    const name = form.name.trim()
    const phone = form.phone.trim()
    const nextErrors: LenderValidationErrors = {}

    if (!name) nextErrors.name = REQUIRED_FIELD_MESSAGE
    if (!phone) nextErrors.phone = REQUIRED_FIELD_MESSAGE
    else if ((!editItem || phone !== String(editItem.phone || '').trim()) && !isValidBdPhone(phone)) nextErrors.phone = INVALID_PHONE_MESSAGE

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    const payload = {
      ...form,
      name,
      phone,
      address: form.address.trim(),
      notes: form.notes.trim(),
      lender_type: form.lender_type,
      direction: form.direction,
      loan_date: form.loan_date || null,
      loan_amount: loanAmount,
      interest_rate: Number(form.interest_rate || 0),
      monthly_amount: Number(form.monthly_amount || 0),
      // The opening balance is no longer typed; it is what the loan says.
      // Kept in step because the Balance page, the statements and the SMS all
      // read it, and an account whose two columns disagreed would show one
      // figure on this page and another everywhere else. Negative is "we owe
      // them", which is the convention every loan screen already reads.
      opening_balance: form.direction === 'taken' ? -loanAmount : loanAmount,
      opening_date: form.loan_date || null,
      owner_id: ownerId,
      created_by: user?.id,
    }
    if (usingFallback) {
      const saved = saveStoredLoanLender(payload, editItem)
      setLenders(current => editItem
        ? current.map(item => item.id === saved.id ? saved : item)
        : [saved, ...current])
      toast.success(editItem ? 'Bank / Person updated' : 'Bank / Person saved')
      resetForm()
      loadAll()
      return
    }

    setSaving(true)
    const { data, error } = await saveToSupabase(payload).finally(() => setSaving(false))

    // A failure is a failure. This used to divert into localStorage whenever the
    // error text merely mentioned loan_lenders - which covers foreign key
    // violations, validation errors and permission errors - and then show a green
    // "Bank / Person saved". The endpoint exists, so anything going wrong here is
    // something the operator needs to see.
    if (error) return toast.error(error.message || 'Could not save this bank / person')

    // And a response with no row is also a failure, not a reason to write locally.
    // The old code took that branch silently and reported success.
    if (!data) return toast.error('The server did not confirm the save. Please try again.')

    setLenders(current => editItem
      ? current.map(item => item.id === data.id ? data : item)
      : [data, ...current.filter(item => item.id !== data.id)])

    toast.success(editItem ? 'Bank / Person updated' : 'Bank / Person saved')

    // After that toast, and before resetForm() clears the name and the amount:
    // the account is on the books whatever the gateway says.
    await textWelcome(data, Number(data.opening_balance || 0))

    resetForm()
    loadAll()
  }

  async function lenderHasTransactionHistory(item: any) {
    const checks: any[] = []

    if (item.id && isUuid(String(item.id))) {
      checks.push(
        supabase
          .from('loans')
          .select('id', { count: 'exact', head: true })
          .eq('lender_id', item.id)
      )
    }

    if (item.name) {
      checks.push(
        supabase
          .from('loans')
          .select('id', { count: 'exact', head: true })
          .eq('lender_name', item.name)
      )
    }

    const results = await Promise.all(checks)
    for (const result of results) {
      if (result.error) {
        if (isValidationSchemaError(result.error)) {
          console.warn('Skipping lender history validation check', result.error)
          continue
        }
        throw result.error
      }
      if (Number(result.count || 0) > 0) return true
    }

    return false
  }

  async function deleteItem(item: any) {
    if (!(await confirmAction({
      title: 'Delete Bank / Person?',
      message: 'Are you sure you want to delete this profile? This will permanently wipe the record if no histories are attached.',
      confirmText: 'Yes, Delete',
      cancelText: 'No, Cancel',
    }))) return

    try {
      if (await lenderHasTransactionHistory(item)) {
        toast.error(LINKED_LENDER_DELETE_MESSAGE)
        return
      }
    } catch (error: any) {
      if (!isValidationSchemaError(error)) {
        toast.error(error.message || 'Failed to validate transaction history')
        return
      }
      console.warn('Loan lender delete validation skipped', error)
    }

    if (usingFallback || isLocalOnlyLender(item)) {
      deleteStoredLoanLender(item)
      setLenders(current => current.filter(lender => lender.id !== item.id && String(lender.name || '').trim().toLowerCase() !== String(item.name || '').trim().toLowerCase()))
      toast.success('Bank / Person deleted successfully.')
      loadAll()
      return
    }

    addRecycleItem({
      type: 'loanManagement',
      table: usingFallback ? undefined : 'loan_lenders',
      title: item.name || '-',
      subtitle: item.phone || item.lender_type || '-',
      amount: Number(item.opening_balance || 0),
      data: item,
    })
    if (usingFallback) {
      deleteStoredLoanLender(item)
      toast.success('Bank / Person deleted successfully.')
      loadAll()
      return
    }

    const { error } = await supabase.from('loan_lenders').delete().eq('id', item.id)
    if (isLoanLenderTableMissing(error)) {
      setUsingFallback(true)
      deleteStoredLoanLender(item)
      toast.success('Bank / Person deleted successfully.')
      loadAll()
      return
    }
    if (error) {
      const message = String(error.message || '')
      if (message.includes('existing transaction history')) return toast.error(LINKED_LENDER_DELETE_MESSAGE)
      return toast.error(error.message)
    }
    toast.success('Bank / Person deleted successfully.')
    loadAll()
  }

  return (
    <div className="p-6">
      <PageHeader
        title="Bank / Person List"
        subtitle="Loan account information"
        actions={<button onClick={() => openModal()} className="btn-primary"><Plus size={16} /> Add Bank / Person</button>}
      />

      <div className="card overflow-x-auto p-0">
        <div className="p-4 border-b border-slate-100 font-semibold text-slate-800">Bank / Person List</div>
        <table className="w-full text-sm">
          <thead className="table-header">
            <tr>
              <th className="text-left py-2 px-4 w-12">#</th>
              <th className="text-left py-2 px-4">Name</th>
              <th className="text-left py-2 px-4">Loan Type</th>
              <th className="text-left py-2 px-4">Phone</th>
              <th className="text-left py-2 px-4 whitespace-nowrap">Loan Date</th>
              <th className="text-right py-2 px-4 whitespace-nowrap">Loan Amount</th>
              <th className="text-right py-2 px-4 whitespace-nowrap">Profit Rate</th>
              <th className="text-right py-2 px-4 whitespace-nowrap">Monthly</th>
              <th className="text-left py-2 px-4">Status</th>
              <th className="text-right py-2 px-4">Action</th>
            </tr>
          </thead>
          <tbody>
            {lenders.map((lender, index) => (
                <tr key={lender.id} className="table-row">
                  <td className="py-2.5 px-4 text-slate-500">{index + 1}</td>
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2">
                      {lender.lender_type === 'bank' || lender.lender_type === 'ngo'
                        ? <Building2 size={16} className="text-slate-600" />
                        : <UserCircle size={16} className="text-slate-500" />}
                      <div>
                        <p className="font-medium text-slate-800">{lender.name}</p>
                        <p className="text-xs text-slate-400">{lenderTypeLabel(lender.lender_type)}{lender.address ? ` · ${lender.address}` : ''}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-4">
                    {/* Red for money the shop owes, green for money owed to it
                        - the same two colours the dashboard and the SMS use. */}
                    <span className={lender.direction === 'given' ? 'badge-green' : 'badge-red'}>
                      {lender.direction === 'given' ? 'Given (Pawna)' : 'Taken (Dena)'}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-slate-500">{lender.phone || <NoValue />}</td>
                  <td className="py-2.5 px-4 whitespace-nowrap text-slate-600">
                    {lender.loan_date || lender.opening_date
                      ? formatDate(lender.loan_date || lender.opening_date)
                      : <NoValue />}
                  </td>
                  <td className="py-2.5 px-4 text-right font-semibold text-slate-800">
                    {formatCurr(Number(lender.loan_amount || 0) || Math.abs(Number(lender.opening_balance || 0)))}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-600">
                    {Number(lender.interest_rate || 0) > 0 ? `${Number(lender.interest_rate)}%` : <NoValue />}
                  </td>
                  <td className="py-2.5 px-4 text-right text-slate-600">
                    {Number(lender.monthly_amount || 0) > 0 ? formatCurr(Number(lender.monthly_amount)) : <NoValue />}
                  </td>
                  <td className="py-2.5 px-4">{lender.is_active ? <span className="badge-green">Active</span> : <span className="badge-red">Inactive</span>}</td>
                  <td className="py-2.5 px-4">
                    <div className="flex justify-end gap-2">
                      <button onClick={() => openModal(lender)} className="text-slate-400 hover:text-slate-700"><Pencil size={15} /></button>
                      <button onClick={() => deleteItem(lender)} className="text-slate-400 hover:text-brand-red"><Trash2 size={15} /></button>
                    </div>
                  </td>
                </tr>
            ))}
            {lenders.length === 0 && <tr><td colSpan={10} className="text-center py-8 text-slate-400">No bank/person added</td></tr>}
          </tbody>
        </table>
      </div>

      <Modal isOpen={showModal} onClose={resetForm} title={editItem ? 'Edit Bank / Person' : 'Add Bank / Person'}>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); save() }} noValidate>
          {/* Asked first, because every other word on the page follows it:
              dena or pawna, repaid or lent, owed or owing. */}
          <div>
            <span className="label">{requiredLabel('Loan type')}</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Loan type">
              {([
                { key: 'taken', title: 'Loan taken (Dena)', hint: 'Bank, NGO or person gave me money', dot: 'bg-brand-red' },
                { key: 'given', title: 'Loan given (Pawna)', hint: 'I gave money to someone', dot: 'bg-brand-green' },
              ] as const).map(option => (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={form.direction === option.key}
                  onClick={() => setForm({ ...form, direction: option.key })}
                  className={`rounded-xl border px-3 py-2 text-left transition ${
                    form.direction === option.key ? 'border-navy-900 bg-navy-900 text-white' : 'border-neutral-200 bg-white hover:bg-neutral-50'
                  }`}
                >
                  <span className="flex items-center gap-2 text-xs font-semibold">
                    <span className={`h-2 w-2 rounded-full ${option.dot}`} />
                    {option.title}
                  </span>
                  <span className={`mt-0.5 block text-[11px] ${form.direction === option.key ? 'text-white/60' : 'text-neutral-500'}`}>
                    {option.hint}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="label">{requiredLabel('Taken from / given to')}</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Taken from or given to">
              {([
                { key: 'bank', title: 'Bank', hint: 'Bank loan' },
                { key: 'ngo', title: 'NGO', hint: 'NGO / microfinance' },
                { key: 'person', title: 'Person', hint: 'Friend, relative, investor' },
              ] as const).map(option => (
                <button
                  key={option.key}
                  type="button"
                  role="radio"
                  aria-checked={form.lender_type === option.key}
                  onClick={() => setForm({ ...form, lender_type: option.key })}
                  className={`rounded-xl border px-3 py-2 text-left transition ${
                    form.lender_type === option.key ? 'border-navy-900 bg-navy-900 text-white' : 'border-neutral-200 bg-white hover:bg-neutral-50'
                  }`}
                >
                  <span className="block text-xs font-semibold">{option.title}</span>
                  <span className={`mt-0.5 block text-[11px] ${form.lender_type === option.key ? 'text-white/60' : 'text-neutral-500'}`}>
                    {option.hint}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-3">
              <label className="label" htmlFor="loan-lender-list-f1">{requiredLabel('Name')}</label>
              {/* Text them the balance their account opens on. Only shown when
                  creating - there is nothing to welcome somebody to on an edit. */}
              {!editItem && (
                <label className="mb-1 flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-600">
                  <span>Welcome SMS</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={smsWelcome}
                    onClick={() => setSmsWelcome(prev => {
                      localStorage.setItem(SMS_ACCOUNT_KEY, prev ? '0' : '1')
                      return !prev
                    })}
                    className={`relative h-5 w-9 rounded-full transition-colors ${smsWelcome ? 'bg-brand-green' : 'bg-slate-300'}`}
                  >
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${smsWelcome ? 'left-[1.125rem]' : 'left-0.5'}`} />
                  </button>
                </label>
              )}
            </div>
            <input id="loan-lender-list-f1"
              className={inputClass('name')}
              value={form.name}
              required
              aria-invalid={!!errors.name}
              onChange={e => {
                clearError('name')
                setForm({ ...form, name: e.target.value })
              }}
            />
            {errors.name && <p className="mt-1 text-xs font-medium text-red-600">{errors.name}</p>}
          </div>
          <div>
            <label className="label" htmlFor="loan-lender-list-f3">{requiredLabel('Phone')}</label>
            <input id="loan-lender-list-f3"
              className={inputClass('phone')}
              value={form.phone}
              required
              aria-invalid={!!errors.phone}
              onChange={e => {
                clearError('phone')
                setForm({ ...form, phone: e.target.value })
              }}
            />
            {errors.phone && <p className="mt-1 text-xs font-medium text-red-600">{errors.phone}</p>}
          </div>
          <div>
            <label className="label" htmlFor="loan-lender-list-f4">Branch / Address</label>
            <input id="loan-lender-list-f4" className="input" value={form.address} placeholder="e.g. Maijdee Branch" onChange={e => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="loan-lender-list-f7">{requiredLabel('Loan date')}</label>
              <input id="loan-lender-list-f7"
                type="date"
                className="input"
                value={form.loan_date}
                onChange={e => setForm({ ...form, loan_date: e.target.value })}
              />
            </div>
            <div>
              <label className="label" htmlFor="loan-lender-list-f8">{requiredLabel('Loan amount (Tk)')}</label>
              <input id="loan-lender-list-f8"
                type="number"
                min={0}
                inputMode="decimal"
                className="input"
                placeholder="0"
                value={form.loan_amount || ''}
                onChange={e => setForm({ ...form, loan_amount: Number(e.target.value) })}
              />
            </div>
          </div>
          <p className="-mt-1 text-xs text-slate-500">
            If the loan started before you used this software, enter the amount still left today.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="loan-lender-list-f9">Profit / interest rate (% per year)</label>
              <input id="loan-lender-list-f9"
                type="number"
                min={0}
                inputMode="decimal"
                className="input"
                placeholder="0"
                value={form.interest_rate || ''}
                onChange={e => setForm({ ...form, interest_rate: Number(e.target.value) })}
              />
            </div>
            <div>
              <label className="label" htmlFor="loan-lender-list-f10">Monthly installment (Tk)</label>
              <input id="loan-lender-list-f10"
                type="number"
                min={0}
                inputMode="decimal"
                className="input"
                placeholder="0"
                value={form.monthly_amount || ''}
                onChange={e => setForm({ ...form, monthly_amount: Number(e.target.value) })}
              />
            </div>
          </div>
          <p className="-mt-1 text-xs text-slate-500">
            What you pay every month. If you only pay profit each month, enter the profit amount.
            Leave empty if there is no fixed installment.
          </p>
          <div><label className="label" htmlFor="loan-lender-list-f6">Notes</label><textarea id="loan-lender-list-f6" className="input" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
          <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" checked={form.is_active} onChange={e => setForm({ ...form, is_active: e.target.checked })} /> Active</label>
          <div className="flex gap-2 pt-2">
            <button type="submit" disabled={saving} className="btn-primary flex-1 justify-center disabled:opacity-60 disabled:cursor-not-allowed"><Save size={16} /> {saving ? 'Saving...' : editItem ? 'Update' : 'Save'}</button>
            <button type="button" onClick={resetForm} className="btn-secondary flex-1 justify-center">Cancel</button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
