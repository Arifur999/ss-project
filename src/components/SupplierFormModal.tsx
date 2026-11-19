import React, { useEffect, useState } from 'react'
import { ArrowRightIcon as ArrowRight } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import Modal from './Modal'
import { supabase } from '../lib/supabase'
import { useLang } from '../context/LanguageContext'

/**
 * Add or edit a supplier.
 *
 * The opening balance is asked the way the design asks it, as two plain
 * questions rather than one field called "Opening Due" with a "Dena / Pawna"
 * dropdown beside it. Is anything pending, and who owes whom - then how much.
 * The old form expected the owner to know which of two Bengali accounting
 * words their situation was; this one asks who pays whom and works the word
 * out itself.
 *
 * The sentence underneath says what the answer means for the books before it
 * is saved, because getting this backwards puts every later balance for that
 * supplier on the wrong side.
 */

type Pending = 'none' | 'owe' | 'advance'

export default function SupplierFormModal({
  isOpen, onClose, onSaved, editing,
}: {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void | Promise<void>
  /** The supplier row to edit, or null to add one. */
  editing?: any | null
}) {
  const { t, formatCurr } = useLang()

  const blank = () => ({
    company_name: '',
    phone: '',
    person_name: '',
    address: '',
    pending: 'none' as Pending,
    amount: 0,
  })

  const [form, setForm] = useState(blank())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Reset on every open: the modal stays mounted between openings.
  useEffect(() => {
    if (!isOpen) return
    setError('')
    if (!editing) { setForm(blank()); return }

    const amount = Number(editing.opening_due || 0)
    setForm({
      company_name: String(editing.company_name || editing.name || ''),
      phone: String(editing.phone || ''),
      person_name: String(editing.person_name || ''),
      address: String(editing.address || ''),
      // "dena" is what the business owes; "pawna" is what it is owed.
      pending: amount <= 0 ? 'none' : String(editing.due_type || 'dena') === 'pawna' ? 'advance' : 'owe',
      amount,
    })
  }, [isOpen, editing])

  const name = form.company_name.trim() || t('supplier_thisSupplier')

  const summary = form.pending === 'none'
    ? t('supplier_sumNone').replace('{n}', name)
    : form.pending === 'owe'
      ? t('supplier_sumOwe').replace('{n}', name).replace('{a}', formatCurr(form.amount))
      : t('supplier_sumAdv').replace('{n}', name).replace('{a}', formatCurr(form.amount))

  async function save() {
    if (!form.company_name.trim() || !form.phone.trim()) { setError(t('supplier_errCo')); return }
    if (form.pending !== 'none' && (!form.amount || form.amount <= 0)) { setError(t('supplier_errAmt')); return }
    setError('')

    const payload = {
      // `name` is the column the rest of the app falls back to, so it is kept
      // in step with the company name rather than left empty.
      name: form.company_name.trim(),
      company_name: form.company_name.trim(),
      person_name: form.person_name.trim(),
      phone: form.phone.trim(),
      address: form.address.trim(),
      opening_due: form.pending === 'none' ? 0 : form.amount,
      due_type: form.pending === 'advance' ? 'pawna' : 'dena',
    }

    try {
      setSaving(true)
      const { error: failed } = editing?.id
        ? await supabase.from('suppliers').update(payload).eq('id', editing.id)
        : await supabase.from('suppliers').insert(payload)
      if (failed) throw failed

      toast.success(editing ? t('common_updated') : t('supplier_supSaved'))
      onClose()
      await onSaved()
    } catch (failed: any) {
      toast.error(failed?.message || 'Failed to save supplier')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? t('supplier_editSupplier') : t('supplier_newSupplier')}
      size="lg"
    >
      <div className="space-y-3.5">
        <p className="text-sm text-slate-500">{t('supplier_supModalSub')}</p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={t('supplier_companyName')} required>
            <input
              className="input"
              value={form.company_name}
              onChange={event => setForm({ ...form, company_name: event.target.value })}
            />
          </Field>
          <Field label={t('common_phone')} required>
            <input
              className="input"
              value={form.phone}
              onChange={event => setForm({ ...form, phone: event.target.value })}
              placeholder={t('settings_phonePlaceholder', '01XXXXXXXXX')}
            />
          </Field>
          <Field label={t('supplier_contactPerson')}>
            <input
              className="input"
              value={form.person_name}
              onChange={event => setForm({ ...form, person_name: event.target.value })}
            />
          </Field>
          <Field label={t('supplier_addressLbl')}>
            <input
              className="input"
              value={form.address}
              onChange={event => setForm({ ...form, address: event.target.value })}
            />
          </Field>
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-100 pt-3.5">
          <span className="text-[14.5px] font-bold text-slate-900">{t('supplier_q1')}</span>
          <div className="grid grid-cols-2 gap-2.5">
            <Pick
              active={form.pending !== 'none'}
              onClick={() => setForm({ ...form, pending: form.pending === 'none' ? 'owe' : form.pending })}
              label={t('common_yes', 'Yes')}
            />
            <Pick
              active={form.pending === 'none'}
              onClick={() => setForm({ ...form, pending: 'none', amount: 0 })}
              label={t('common_no', 'No')}
            />
          </div>
        </div>

        {/* Asked as a direction rather than as the word "dena" or "pawna": the
            owner knows who hands money to whom, and the accounting word is
            this form's job to work out, not theirs. */}
        {form.pending !== 'none' && (
          <>
            <div className="flex flex-col gap-2">
              <span className="text-[14.5px] font-bold text-slate-900">{t('supplier_q2')}</span>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Direction
                  active={form.pending === 'owe'}
                  onClick={() => setForm({ ...form, pending: 'owe' })}
                  from={t('supplier_capMe')}
                  to={t('supplier_capSup')}
                  caption={t('supplier_openDue')}
                  tone="red"
                />
                <Direction
                  active={form.pending === 'advance'}
                  onClick={() => setForm({ ...form, pending: 'advance' })}
                  from={t('supplier_capSup')}
                  to={t('supplier_capMe')}
                  caption={t('supplier_openAdv')}
                  tone="green"
                />
              </div>
            </div>

            {/* The amount's label takes the name of whichever side was picked,
                so the field says which of the two figures is being typed
                rather than leaving it to the arrow above. */}
            <Field label={`${form.pending === 'owe' ? t('supplier_openDue') : t('supplier_openAdv')} ${t('supplier_taka')}`}>
              <input
                type="number" min={0} className="input font-semibold"
                value={form.amount || ''}
                onChange={event => setForm({ ...form, amount: Number(event.target.value) })}
              />
            </Field>
          </>
        )}

        <p className="rounded-[10px] bg-blue-50 px-3 py-2.5 text-[13.5px] font-semibold text-blue-900">{summary}</p>

        {error && <p className="text-[13.5px] font-medium text-brand-red">{error}</p>}

        <div className="flex justify-end gap-2.5 pt-1">
          <button type="button" className="btn-secondary !rounded-full" onClick={onClose}>
            {t('common_cancel', 'Cancel')}
          </button>
          <button type="button" className="btn-primary !rounded-full" disabled={saving} onClick={() => void save()}>
            {editing ? t('supplier_saveEdit') : t('supplier_saveSup')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="label mb-0">
        {label}{required && <span className="ml-0.5 text-brand-red">*</span>}
      </label>
      {children}
    </div>
  )
}

function Pick({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
        active ? 'border-navy-900 bg-neutral-50 text-slate-800 ring-2 ring-navy-900/10' : 'border-slate-200 text-slate-600 hover:bg-neutral-50'
      }`}
    >
      {label}
    </button>
  )
}

/**
 * Who hands money to whom, drawn as the arrow it is.
 *
 * The caption names the figure in the words the books use - opening due or
 * advance - because the arrow says which direction the money goes but not what
 * the resulting number is called, and that name is what the owner will look
 * for everywhere else in the app.
 */
function Direction({ active, onClick, from, to, caption, tone }: {
  active: boolean
  onClick: () => void
  from: string
  to: string
  caption: string
  tone: 'red' | 'green'
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex flex-col items-center gap-1.5 rounded-xl border px-3 py-3 transition ${
        active ? 'border-navy-900 bg-neutral-50 ring-2 ring-navy-900/10' : 'border-slate-200 hover:bg-neutral-50'
      }`}
    >
      <span className="flex items-center justify-center gap-2.5">
        <span className="text-[11.5px] font-semibold text-slate-700">{from}</span>
        <span className={`flex items-center gap-0.5 text-[13px] font-bold ${tone === 'red' ? 'text-brand-red' : 'text-brand-green'}`}>
          ৳ <ArrowRight size={13} weight="bold" />
        </span>
        <span className="text-[11.5px] font-semibold text-slate-700">{to}</span>
      </span>
      <span className={`text-xs font-bold ${tone === 'red' ? 'text-brand-red' : 'text-brand-green'}`}>{caption}</span>
    </button>
  )
}
