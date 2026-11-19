import React, { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from './Modal'
import SearchableSelect from './SearchableSelect'
import { supabase } from '../lib/supabase'
import { todayISO } from '../lib/utils'
import { useAuth } from '../context/AuthContext'
import { useLang } from '../context/LanguageContext'

/**
 * Record a payment to a supplier, or commission from one.
 *
 * Shared rather than written on each page that needs it, because one decision
 * inside it is load-bearing for the whole supplier section: whether a
 * commission carries an account. A commission the supplier cut off a due
 * settles part of the bill and no money moves; one they hand over lands in an
 * account and leaves the bill where it was. Every balance, ledger and report
 * in the section reads that single field, so there must be exactly one place
 * that writes it.
 *
 * Goods returned is deliberately absent. A return is a damage entry and the
 * API will not create one through these endpoints, so Damage stays the one
 * place that records a breakage rather than this form writing half a record
 * and leaving inventory to disagree with it.
 */

export type TxFormKind = 'payment' | 'commission'

export interface TxEditTarget {
  /** Which table the row being edited lives in. */
  source: 'payment' | 'income'
  rowId: string
  kind: TxFormKind
  date: string
  supplier_id: string
  credited: boolean
  amount: number
  account_id: string
  notes: string
}

const emptyForm = (kind: TxFormKind, supplierId: string) => ({
  kind,
  date: todayISO(),
  supplier_id: supplierId,
  credited: false,
  amount: 0,
  account_id: '',
  notes: '',
})

export default function SupplierTxModal({
  isOpen, onClose, onSaved, suppliers, accounts, editing, defaultKind = 'payment', defaultSupplierId = '',
}: {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void | Promise<void>
  suppliers: { id: string; name?: string; company_name?: string }[]
  accounts: { id: string; name: string }[]
  /** The row to edit, or null to add a new one. */
  editing?: TxEditTarget | null
  defaultKind?: TxFormKind
  /** Pre-chosen supplier, for the button pressed inside one supplier's book. */
  defaultSupplierId?: string
}) {
  const { t } = useLang()
  const { user } = useAuth()
  const [form, setForm] = useState(emptyForm(defaultKind, defaultSupplierId))
  const [saving, setSaving] = useState(false)

  // Reset on every open rather than on mount: the modal stays mounted between
  // openings, so a form left over from the last one would reappear.
  useEffect(() => {
    if (!isOpen) return
    setForm(editing
      ? {
        kind: editing.kind,
        date: editing.date,
        supplier_id: editing.supplier_id,
        credited: editing.credited,
        amount: editing.amount,
        account_id: editing.account_id,
        notes: editing.notes,
      }
      : emptyForm(defaultKind, defaultSupplierId))
  }, [isOpen, editing, defaultKind, defaultSupplierId])

  const supplierOptions = suppliers.map(row => ({ value: String(row.id), label: row.company_name || row.name || '' }))
  const accountOptions = accounts.map(row => ({ value: String(row.id), label: row.name }))

  /** A commission cut off a due moves no money, so it names no account. */
  const needsAccount = form.kind === 'payment' || !form.credited

  async function save() {
    if (!form.supplier_id) { toast.error(t('supplier_errSup')); return }
    if (!form.amount || form.amount <= 0) { toast.error(t('supplier_errAmt')); return }
    if (needsAccount && !form.account_id) { toast.error(t('supplier_errAcc')); return }

    const supplier = suppliers.find(row => String(row.id) === form.supplier_id)
    const supplierName = supplier?.company_name || supplier?.name || ''
    const account = accounts.find(row => String(row.id) === form.account_id)

    try {
      setSaving(true)

      if (form.kind === 'payment') {
        const payload = {
          date: form.date,
          supplier_id: form.supplier_id,
          supplier_name: supplierName,
          amount: form.amount,
          account_id: form.account_id,
          account_name: account?.name || '',
          notes: form.notes,
        }
        const { error } = editing
          ? await supabase.from('supplier_payments').update(payload).eq('id', editing.rowId)
          : await supabase.from('supplier_payments').insert({ ...payload, created_by: user?.id })
        if (error) throw error
      } else {
        const payload = {
          date: form.date,
          income_type: 'supplier',
          supplier_id: form.supplier_id,
          // The API refuses supplier income without the name as well as the id.
          supplier_name: supplierName,
          amount: form.amount,
          // null, not an empty string. This is the field that decides whether
          // the commission settled a due or landed in an account, and the
          // whole supplier section reads it.
          account_id: form.credited ? null : form.account_id,
          account_name: form.credited ? '' : (account?.name || ''),
          notes: form.notes,
        }
        const { error } = editing
          ? await supabase.from('other_incomes').update(payload).eq('id', editing.rowId)
          : await supabase.from('other_incomes').insert(payload)
        if (error) throw error
      }

      toast.success(editing ? t('common_updated') : t('supplier_txSaved'))
      onClose()
      await onSaved()
    } catch (error: any) {
      toast.error(error?.message || 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={editing ? t('supplier_editTx') : t('supplier_newTx')} size="md">
      <div className="space-y-4">
        <p className="text-sm text-slate-500">{t('supplier_txModalSub')}</p>

        {/* The kind is fixed once saved: moving a row between the two tables is
            a delete and an insert, not an edit, and doing it silently behind
            this control would lose the row's own history. */}
        {!editing && (
          <div>
            <label className="label">{t('supplier_whatHappened')}</label>
            <div className="grid grid-cols-2 gap-2">
              <Choice
                active={form.kind === 'payment'}
                onClick={() => setForm({ ...form, kind: 'payment', credited: false })}
                title={t('supplier_kPayL')}
                hint={t('supplier_kPayH')}
              />
              <Choice
                active={form.kind === 'commission'}
                onClick={() => setForm({ ...form, kind: 'commission' })}
                title={t('supplier_kCommL')}
                hint={t('supplier_kCommH')}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">{t('common_date')}</label>
            <input type="date" className="input" value={form.date} onChange={event => setForm({ ...form, date: event.target.value })} />
          </div>
          <div>
            <label className="label">{t('supplier_spTitle')}</label>
            <SearchableSelect
              value={form.supplier_id}
              onChange={value => setForm({ ...form, supplier_id: value })}
              options={supplierOptions}
              placeholder={t('supplier_pickSupplier')}
            />
          </div>
        </div>

        {/* The choice nothing else in the app could express: until this form
            existed the Others Income page required an account, so only
            commission received as cash could be recorded at all. */}
        {form.kind === 'commission' && (
          <div>
            <label className="label">{t('supplier_howGot')}</label>
            <div className="grid grid-cols-2 gap-2">
              <Choice
                active={form.credited}
                onClick={() => setForm({ ...form, credited: true, account_id: '' })}
                title={t('supplier_hAdj')}
                hint={t('supplier_hAdjH')}
              />
              <Choice
                active={!form.credited}
                onClick={() => setForm({ ...form, credited: false })}
                title={t('supplier_hCash')}
                hint={t('supplier_hCashH')}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="label">{t('supplier_amountTk')}</label>
            <input
              type="number"
              min={0}
              className="input"
              value={form.amount || ''}
              onChange={event => setForm({ ...form, amount: Number(event.target.value) })}
            />
          </div>
          {needsAccount && (
            <div>
              <label className="label">{form.kind === 'payment' ? t('supplier_payFrom') : t('supplier_recvIn')}</label>
              <SearchableSelect
                value={form.account_id}
                onChange={value => setForm({ ...form, account_id: value })}
                options={accountOptions}
                placeholder={t('supplier_pickAcc')}
              />
            </div>
          )}
        </div>

        <div>
          <label className="label">{t('supplier_noteOpt')}</label>
          <input className="input" value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })} />
        </div>

        {/* Said before saving, not after: a credited commission appears in no
            cash account, and an owner who went looking for it on the Balance
            page would think the save had failed. */}
        {form.kind === 'commission' && form.credited && (
          <p className="rounded-lg bg-neutral-50 p-3 text-xs text-slate-600">{t('supplier_commNote')}</p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn-secondary" onClick={onClose}>{t('common_cancel', 'Cancel')}</button>
          <button type="button" className="btn-primary" disabled={saving} onClick={() => void save()}>
            {t('supplier_saveTx')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Choice({ active, onClick, title, hint }: { active: boolean; onClick: () => void; title: string; hint: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-xl border p-3 text-left transition ${
        active ? 'border-navy-900 bg-neutral-50 ring-2 ring-navy-900/10' : 'border-slate-200 hover:bg-neutral-50'
      }`}
    >
      <span className="block text-sm font-semibold text-slate-800">{title}</span>
      <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>
    </button>
  )
}
