import React, { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import Modal from './Modal'
import SearchableSelect from './SearchableSelect'
import { supabase } from '../lib/supabase'
import { useLang } from '../context/LanguageContext'
import {
  coversMonthKey,
  monthsCovered,
  monthsInPeriod,
  periodFromMonthly,
  type TargetMode,
  type TargetRow,
} from '../lib/supplierTargets'

/**
 * Set a purchase target, the three ways the owner thinks of one.
 *
 * One month, a run of months at the same figure, or a yearly total split over
 * twelve. All three are stored as one row - a start month, an end month and a
 * total - so no screen has to know which route a target came by.
 *
 * The month grid under the form is not decoration. A target is agreed per
 * month and the owner can hold several for one supplier, so the only way to
 * know whether this one lands on top of an existing figure is to see which
 * months already have one before saving.
 */

type Mode = TargetMode

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1)

export default function SupplierTargetModal({
  isOpen, onClose, onSaved, suppliers, existing, editing, monthKey, lockedSupplierId,
}: {
  isOpen: boolean
  onClose: () => void
  onSaved: () => void | Promise<void>
  suppliers: { id: string; name?: string; company_name?: string }[]
  /** Every stored target, so the grid can say which months are already taken. */
  existing: TargetRow[]
  editing?: TargetRow | null
  /** This month, for the default year and month. */
  monthKey: string
  /** Set when opened from one supplier's book: the picker is then fixed. */
  lockedSupplierId?: string
}) {
  const { t, formatCurr, monthShort } = useLang()

  const thisYear = Number(monthKey.slice(0, 4))
  const thisMonthNo = Number(monthKey.slice(5, 7))

  const blank = () => ({
    supplier_id: lockedSupplierId || '',
    mode: 'one' as Mode,
    year: thisYear,
    month: thisMonthNo,
    // Empty until the owner clicks them on the grid. Nothing is pre-picked:
    // a range the form chose for them is a range they have to notice and undo.
    from: '',
    to: '',
    amount: 0,
    yearAmount: 0,
  })

  const [form, setForm] = useState(blank())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Reset on every open: the modal stays mounted between openings, so a form
  // left over from the last one would otherwise reappear.
  useEffect(() => {
    if (!isOpen) return
    setError('')

    if (!editing) { setForm(blank()); return }

    // Read the stored row back as the figures that were typed. A row covering
    // one month is a "one month" target; Jan-to-Dec of a single year is the
    // yearly one; anything else is a range.
    const months = monthsInPeriod(editing)
    const total = Number(editing.total_amount || 0)
    const startYear = Number(editing.start_year || thisYear)
    const sameYear = Number(editing.end_year || 0) === startYear
    const mode: Mode = months === 1
      ? 'one'
      : sameYear && Number(editing.start_month) === 1 && Number(editing.end_month) === 12
        ? 'year'
        : 'range'

    setForm({
      supplier_id: String(editing.supplier_id || ''),
      mode,
      year: startYear,
      month: Number(editing.start_month || thisMonthNo),
      from: `${startYear}-${String(editing.start_month).padStart(2, '0')}`,
      to: `${editing.end_year}-${String(editing.end_month).padStart(2, '0')}`,
      amount: mode === 'year' ? 0 : total / months,
      yearAmount: mode === 'year' ? total : 0,
    })
    // Only `isOpen` and `editing` may retrigger this. `blank` is rebuilt on
    // every render, so listing it would reset the form under the owner's hands
    // as they typed; the two dates it closes over are this month's, which does
    // not change while a modal is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editing])

  const supplierOptions = suppliers.map(row => ({ value: String(row.id), label: row.company_name || row.name || '' }))
  const supplierName = suppliers.find(row => String(row.id) === form.supplier_id)
  const hasSupplier = !!form.supplier_id

  const yearOptions = useMemo(
    () => Array.from({ length: 7 }, (_, index) => thisYear - 2 + index),
    [thisYear]
  )

  const figures = useMemo(
    () => periodFromMonthly({
      mode: form.mode,
      year: form.year,
      month: form.month,
      from: form.from,
      to: form.to,
      amount: form.mode === 'year' ? form.yearAmount : form.amount,
    }),
    [form]
  )

  /** Nothing is covered in custom mode until both ends have been clicked. */
  const rangeReady = form.mode !== 'range' || (!!form.from && !!form.to)
  const covered = useMemo(() => (rangeReady ? monthsCovered(figures) : []), [figures, rangeReady])
  const perMonth = figures.months > 0 ? figures.total_amount / figures.months : 0

  const monthName = (key: string) => monthShort(Number(key.slice(5, 7)))
  const selectedText = !form.from
    ? ''
    : !form.to
      ? `${monthName(form.from)} …`
      : `${monthName(form.from)} – ${monthName(form.to)}`

  /**
   * Clicking the grid picks the range: first click sets one end, second sets
   * the other, a third starts again. Clicked out of order they are swapped,
   * because the order they were clicked in is not information.
   */
  function pickMonth(month: number) {
    if (form.mode !== 'range') return
    const key = `${form.year}-${String(month).padStart(2, '0')}`
    if (!form.from || form.to) { setForm({ ...form, from: key, to: '' }); return }
    const [from, to] = key < form.from ? [key, form.from] : [form.from, key]
    setForm({ ...form, from, to })
  }

  /** Months in this year that another target already covers for this supplier. */
  const taken = useMemo(() => {
    if (!hasSupplier) return new Map<string, number>()
    const out = new Map<string, number>()
    for (const row of existing) {
      if (String(row.supplier_id || '') !== form.supplier_id) continue
      if (editing && String(row.id || '') === String(editing.id || '')) continue
      const months = monthsInPeriod(row)
      const monthly = months > 0 ? Number(row.total_amount || 0) / months : 0
      for (const month of MONTHS) {
        const key = `${form.year}-${String(month).padStart(2, '0')}`
        if (coversMonthKey(row, key)) out.set(key, monthly)
      }
    }
    return out
  }, [existing, form.supplier_id, form.year, hasSupplier, editing])

  const clashes = covered.filter(month => taken.has(month)).length

  const info = (() => {
    // In custom mode the months come first: there is nothing to total until
    // the owner has said which months they are totalling.
    if (form.mode === 'range' && !rangeReady) return t('supplier_clickFirst')

    const amount = form.mode === 'year' ? form.yearAmount : form.amount
    if (!amount) return t('supplier_infoEmpty')
    if (form.mode === 'one') {
      return t('supplier_oneInfo')
        .replace('{m}', `${monthShort(form.month)} ${form.year}`)
        .replace('{a}', formatCurr(figures.total_amount))
    }
    if (form.mode === 'range') {
      return t('supplier_rangeInfo')
        .replace('{n}', String(figures.months))
        .replace('{a}', formatCurr(perMonth))
        .replace('{t}', formatCurr(figures.total_amount))
    }
    return t('supplier_yearInfo')
      .replace('{a}', formatCurr(perMonth))
      .replace('{t}', formatCurr(figures.total_amount))
  })()

  async function save() {
    if (!form.supplier_id) { setError(t('supplier_errTgSup')); return }
    // Without both ends the range is half-chosen, and saving it would quietly
    // pick an end the owner never clicked.
    if (!rangeReady) { setError(t('supplier_errTgMonths')); return }
    const amount = form.mode === 'year' ? form.yearAmount : form.amount
    if (!amount || amount <= 0) { setError(t('supplier_tgErr')); return }
    setError('')

    const payload = {
      supplier_id: form.supplier_id,
      start_year: figures.start_year,
      start_month: figures.start_month,
      end_year: figures.end_year,
      end_month: figures.end_month,
      total_amount: figures.total_amount,
    }

    try {
      setSaving(true)
      const { error: failed } = editing?.id
        ? await supabase.from('purchase_targets').update(payload).eq('id', editing.id)
        : await supabase.from('purchase_targets').insert(payload)
      if (failed) throw failed

      toast.success(editing ? t('common_updated') : t('supplier_tgSaved'))
      onClose()
      await onSaved()
    } catch (failed: any) {
      toast.error(failed?.message || 'Failed to save target')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? t('supplier_editTarget') : t('supplier_addTarget')}
      size="lg"
    >
      <div className="space-y-3.5">
        {supplierName && (
          <p className="text-[13px] text-slate-500">{supplierName.company_name || supplierName.name}</p>
        )}

        <div className="flex flex-col gap-1.5">
          <label className="label mb-0">{t('supplier_colSupplier')}</label>
          <SearchableSelect
            value={form.supplier_id}
            onChange={value => setForm({ ...form, supplier_id: value })}
            options={supplierOptions}
            placeholder={t('supplier_pickSupplier')}
            allowClear={!lockedSupplierId}
          />
        </div>

        {/* Nothing below this is shown until a supplier is chosen. A target
            belongs to one supplier, and a form that let the amounts be typed
            first would be asking the owner to fill it in backwards. */}
        {!hasSupplier && (
          <p className="rounded-[10px] bg-slate-50 px-3.5 py-3 text-[13.5px] text-slate-600">
            {t('supplier_pickFirst')}
          </p>
        )}

        {hasSupplier && (
          <>
            <div className="flex flex-col gap-2">
              <span className="label mb-0">{t('supplier_howSet')}</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <ModeChoice active={form.mode === 'one'} onClick={() => setForm({ ...form, mode: 'one' })} label={t('supplier_mOne')} hint={t('supplier_mOneH')} />
                <ModeChoice active={form.mode === 'range'} onClick={() => setForm({ ...form, mode: 'range' })} label={t('supplier_mRange')} hint={t('supplier_mRangeH')} />
                <ModeChoice active={form.mode === 'year'} onClick={() => setForm({ ...form, mode: 'year' })} label={t('supplier_mYear')} hint={t('supplier_mYearH')} />
              </div>
            </div>

            {form.mode === 'one' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label={t('supplier_pickYear')}>
                  <select className="input" value={form.year} onChange={event => setForm({ ...form, year: Number(event.target.value) })}>
                    {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
                  </select>
                </Field>
                <Field label={t('supplier_pickMonth')}>
                  <select className="input" value={form.month} onChange={event => setForm({ ...form, month: Number(event.target.value) })}>
                    {MONTHS.map(month => <option key={month} value={month}>{monthShort(month)}</option>)}
                  </select>
                </Field>
                <Field label={t('supplier_amountTk')}>
                  <input
                    type="number" min={0} className="input font-semibold"
                    value={form.amount || ''}
                    onChange={event => setForm({ ...form, amount: Number(event.target.value) })}
                  />
                </Field>
              </div>
            )}

            {form.mode === 'range' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label={t('supplier_pickYear')}>
                  <select className="input" value={form.year} onChange={event => setForm({ ...form, year: Number(event.target.value), from: '', to: '' })}>
                    {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
                  </select>
                </Field>
                {/* Read-only: the months are chosen on the grid below, which is
                    the only place that can also show what is already set. */}
                <Field label={t('supplier_selMonths')}>
                  <input className="input bg-neutral-50" readOnly value={selectedText} placeholder={t('supplier_clickFirst')} />
                </Field>
                <Field label={t('supplier_totalTg')}>
                  <input
                    type="number" min={0} className="input font-semibold"
                    value={form.amount || ''}
                    onChange={event => setForm({ ...form, amount: Number(event.target.value) })}
                  />
                </Field>
              </div>
            )}

            {form.mode === 'year' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label={t('supplier_pickYear')}>
                  <select className="input" value={form.year} onChange={event => setForm({ ...form, year: Number(event.target.value) })}>
                    {yearOptions.map(year => <option key={year} value={year}>{year}</option>)}
                  </select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label={t('supplier_yearTotal')}>
                    <input
                      type="number" min={0} className="input font-semibold"
                      value={form.yearAmount || ''}
                      onChange={event => setForm({ ...form, yearAmount: Number(event.target.value) })}
                    />
                  </Field>
                </div>
              </div>
            )}

            {/* Which months of this year already carry a figure for this
                supplier, and which this target is about to cover. Without it
            {/* Always shown, not only when something is already set: in custom
                mode this grid IS the month picker, and it is also the only
                place that can say which months a save is about to replace. */}
            <div className="flex flex-col gap-2">
              <span className="label mb-0">{t('supplier_gridTitle').replace('{y}', String(form.year))}</span>
              <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))' }}>
                {MONTHS.map(month => {
                  const key = `${form.year}-${String(month).padStart(2, '0')}`
                  const already = taken.get(key)
                  const covering = covered.includes(key)
                  const pickable = form.mode === 'range'
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => pickMonth(month)}
                      disabled={!pickable}
                      aria-pressed={covering}
                      className={`rounded-lg border bg-white px-2 py-1.5 text-center transition ${
                        covering ? 'border-navy-900 ring-1 ring-navy-900/10' : 'border-slate-200'
                      } ${pickable ? 'cursor-pointer hover:border-navy-900' : 'cursor-default'}`}
                    >
                      <span className="block text-xs font-bold text-slate-700">{monthShort(month)}</span>
                      <span className={`block text-[11.5px] ${already ? 'text-slate-600' : 'text-slate-400'}`}>
                        {already ? formatCurr(already) : t('supplier_gridEmpty')}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <p className="rounded-[10px] bg-blue-50 px-3 py-2.5 text-[13.5px] font-semibold text-blue-900">{info}</p>

            {clashes > 0 && (
              <p className="text-[12.5px] text-slate-600">
                {t('supplier_overInfo').replace('{n}', String(clashes))}
              </p>
            )}

            {/* The rule the owner most needs to know before agreeing a figure,
                and the one most likely to be assumed wrong. */}
            <p className="text-[12.5px] text-slate-600">{t('supplier_tgCountNote')}</p>
          </>
        )}

        {error && <p className="text-[13.5px] font-medium text-brand-red">{error}</p>}

        <div className="flex justify-end gap-2.5 pt-1">
          <button type="button" className="btn-secondary !rounded-full" onClick={onClose}>
            {t('common_cancel', 'Cancel')}
          </button>
          <button type="button" className="btn-primary !rounded-full" disabled={saving} onClick={() => void save()}>
            {t('supplier_saveTarget')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="label mb-0">{label}</label>
      {children}
    </div>
  )
}

function ModeChoice({ active, onClick, label, hint }: { active: boolean; onClick: () => void; label: string; hint: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-xl border px-3 py-2.5 text-left transition ${
        active ? 'border-navy-900 bg-neutral-50 ring-2 ring-navy-900/10' : 'border-slate-200 hover:bg-neutral-50'
      }`}
    >
      <span className="block text-sm font-semibold text-slate-800">{label}</span>
      <span className="mt-0.5 block text-[11.5px] text-slate-500">{hint}</span>
    </button>
  )
}
