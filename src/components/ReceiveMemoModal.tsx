import React, { useEffect, useMemo, useState } from 'react'
import { TrashIcon as Trash, TruckIcon as Truck, InfoIcon as Info } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import Modal from './Modal'
import TableScroller from './TableScroller'
import { supabase } from '../lib/supabase'
import { useLang } from '../context/LanguageContext'
import { todayISO } from '../lib/utils'
import { createReceiveMemo } from '../services/purchase.services'
import type { PendingLine } from '../lib/pendingProducts'

/**
 * Recording one delivery.
 *
 * A lorry arrives from one supplier carrying goods against whatever orders
 * happen to be open with them, and one memo covers the lot - which is why
 * lines are added by product code rather than by first choosing an order.
 * Typing a code finds the oldest order still waiting for that product, so the
 * person at the gate never has to know which PO a chair belongs to.
 *
 * One supplier per memo. The first line decides it, and every later line is
 * matched within it: goods from two companies did not arrive on one lorry, and
 * a memo that claimed they did would be a receipt nobody could sign.
 */
export default function ReceiveMemoModal({
  isOpen, lines, startWith, onClose, onSaved,
}: {
  isOpen: boolean
  /** Every pending line in the workspace - what a code may be matched against. */
  lines: PendingLine[]
  /** Lines the page opened the modal with, e.g. the row whose Receive was pressed. */
  startWith: PendingLine[]
  onClose: () => void
  onSaved: () => void
}) {
  const { t, formatCurr } = useLang()

  const [date, setDate] = useState(todayISO())
  const [supplier, setSupplier] = useState('')
  const [vehicle, setVehicle] = useState('')
  const [driverName, setDriverName] = useState('')
  const [driverPhone, setDriverPhone] = useState('')
  const [receiver, setReceiver] = useState('')
  const [note, setNote] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  // Most deliveries have nothing to say about them, so the box is out of the
  // way until it is wanted - and back in view by itself once there is a note
  // in it, because a note nobody can see is a note nobody will correct.
  const [noteOpen, setNoteOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  /** purchase_item id -> what is being received on it, as typed. */
  const [picked, setPicked] = useState<string[]>([])
  const [qty, setQty] = useState<Record<string, string>>({})

  const [employees, setEmployees] = useState<any[]>([])

  useEffect(() => {
    if (!isOpen) return
    void (async () => {
      const { data } = await supabase.from('employees').select('id, name, phone').eq('is_active', true)
      setEmployees(data || [])
    })()
  }, [isOpen])

  // Each opening starts clean, except for the line the page sent in.
  useEffect(() => {
    if (!isOpen) return
    const ids = startWith.map(line => line.id)
    setPicked(ids)
    setQty(Object.fromEntries(startWith.map(line => [line.id, String(line.pending)])))
    setSupplier(startWith[0]?.supplier || '')
    setDate(todayISO())
    setVehicle(''); setDriverName(''); setDriverPhone(''); setReceiver(''); setNote('')
    setCode(''); setError(''); setNoteOpen(false)
    // startWith is a fresh array on every render of the parent; its contents
    // are what matter, so the ids are the dependency rather than the array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, startWith.map(line => line.id).join(',')])

  const byId = useMemo(() => new Map(lines.map(line => [line.id, line])), [lines])
  const rows = useMemo(() => picked.map(id => byId.get(id)).filter(Boolean) as PendingLine[], [picked, byId])

  const suppliers = useMemo(
    () => [...new Set(lines.map(line => line.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [lines],
  )

  const employee = employees.find(row => String(row.name) === receiver)

  /** Open on request, and open anyway once something has been typed into it. */
  const showNote = noteOpen || !!note

  /**
   * The codes this supplier still owes, each with how many.
   *
   * A datalist rather than a dropdown: the person at the gate usually types
   * or scans the code off the product, and only wants the list when they
   * cannot read it. Quantities are summed across orders, because the same
   * product is often pending on more than one.
   */
  const codeOptions = useMemo(() => {
    const totals = new Map<string, { name: string; pending: number }>()
    for (const line of lines) {
      if (supplier && line.supplier !== supplier) continue
      const found = totals.get(line.code)
      if (found) found.pending += line.pending
      else totals.set(line.code, { name: line.name, pending: line.pending })
    }
    return [...totals.entries()].map(([value, info]) => ({ value, ...info }))
  }, [lines, supplier])

  const qtyOf = (line: PendingLine) => {
    const raw = qty[line.id]
    const value = Math.floor(Number(raw))
    return Number.isFinite(value) && value > 0 ? value : 0
  }
  const tooMany = (line: PendingLine) => qtyOf(line) > line.pending

  const totalQty = rows.reduce((sum, line) => sum + (tooMany(line) ? 0 : qtyOf(line)), 0)
  const totalValue = rows.reduce((sum, line) => sum + (tooMany(line) ? 0 : qtyOf(line)) * line.unitCost, 0)

  /**
   * Add a line by product code.
   *
   * Oldest order first, and only orders with this supplier: the same product
   * is often pending on three orders at once, and the one that has been
   * waiting longest is the one a delivery settles.
   */
  function addCode(raw: string) {
    const wanted = String(raw || '').trim()
    if (!wanted) return

    const all = lines.filter(line => line.code === wanted)
    if (all.length === 0) {
      setError(t('rcv_errNoPending').replace('{c}', wanted))
      return
    }

    const here = supplier ? all.filter(line => line.supplier === supplier) : all
    if (here.length === 0) {
      setError(t('rcv_errOtherSup').replace('{c}', wanted).replace('{s}', supplier))
      return
    }

    const next = [...here]
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .find(line => !picked.includes(line.id))

    if (!next) {
      setError(t('rcv_errAllAdded').replace('{c}', wanted))
      return
    }

    setPicked([...picked, next.id])
    setQty({ ...qty, [next.id]: String(next.pending) })
    if (!supplier) setSupplier(next.supplier)
    setCode('')
    setError('')
  }

  function removeLine(id: string) {
    const next = picked.filter(value => value !== id)
    setPicked(next)
    setError('')
    // The last line going means the supplier is open again.
    if (next.length === 0) setSupplier('')
  }

  /** Changing supplier drops lines that belong to anybody else. */
  function changeSupplier(name: string) {
    setSupplier(name)
    setPicked(picked.filter(id => !name || byId.get(id)?.supplier === name))
    setError('')
  }

  async function submit() {
    if (!supplier) { setError(t('rcv_errSupplier')); return }
    if (rows.length === 0) { setError(t('rcv_errNoLines')); return }
    if (rows.some(tooMany)) { setError(t('rcv_errTooMany')); return }
    if (totalQty <= 0) { setError(t('rcv_errNoQty')); return }
    if (!receiver.trim()) { setError(t('rcv_errReceiver')); return }

    setSaving(true)
    try {
      const memo = await createReceiveMemo({
        date,
        vehicle_no: vehicle.trim(),
        driver_name: driverName.trim(),
        driver_phone: driverPhone.trim(),
        receiver_name: receiver.trim(),
        receiver_phone: employee?.phone ? String(employee.phone) : '',
        notes: note.trim(),
        lines: rows.filter(line => qtyOf(line) > 0).map(line => ({ purchase_item_id: line.id, qty: qtyOf(line) })),
      })
      toast.success(
        t('rcv_done').replace('{m}', String(memo?.memo_no || '')).replace('{n}', String(totalQty)),
      )
      onSaved()
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Could not save this memo'
      setError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('rcv_title')} size="full">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 py-5">
        <p className="-mt-2 mb-4 text-sm text-slate-500">{t('rcv_subtitle')}</p>

        <section className="mb-5">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-sm font-semibold text-slate-700">{t('rcv_memoInfo')}</h4>
            <button
              type="button"
              aria-expanded={showNote}
              className="text-xs font-semibold text-brand-blue hover:underline"
              onClick={() => setNoteOpen(!showNote)}
            >
              {note ? t('rcv_editNote') : t('rcv_addNote')}
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label>
              <span className="label">{t('rcv_date')} *</span>
              <input type="date" className="input h-10" value={date} onChange={event => setDate(event.target.value)} />
            </label>
            <label>
              <span className="label">{t('purchase_colSupplier')} *</span>
              <select className="input h-10" value={supplier} onChange={event => changeSupplier(event.target.value)}>
                <option value="">{t('rcv_selSupplier')}</option>
                {suppliers.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <label>
              <span className="label">{t('rcv_vehicle')}</span>
              <input className="input h-10" placeholder={t('rcv_vehiclePh')} value={vehicle} onChange={event => setVehicle(event.target.value)} />
            </label>
            <label>
              <span className="label">{t('rcv_driverName')}</span>
              <input className="input h-10" placeholder={t('rcv_driverNamePh')} value={driverName} onChange={event => setDriverName(event.target.value)} />
            </label>
            <label>
              <span className="label">{t('rcv_driverPhone')}</span>
              <input className="input h-10" placeholder="01XXXXXXXXX" value={driverPhone} onChange={event => setDriverPhone(event.target.value)} />
            </label>
            <label>
              <span className="label">{t('rcv_receiver')} *</span>
              <select className="input h-10" value={receiver} onChange={event => setReceiver(event.target.value)}>
                <option value="">{t('rcv_selEmployee')}</option>
                {employees.map(row => <option key={row.id} value={row.name}>{row.name}</option>)}
              </select>
            </label>
            <label>
              <span className="label">{t('rcv_receiverPhone')}</span>
              <input className="input h-10" readOnly value={employee?.phone || ''} placeholder={t('rcv_autoFill')} />
            </label>
            {showNote && (
              <label className="sm:col-span-2">
                <span className="label">{t('common_note')}</span>
                <input
                  className="input h-10"
                  autoFocus
                  placeholder={t('rcv_notePh')}
                  value={note}
                  onChange={event => setNote(event.target.value)}
                />
              </label>
            )}
          </div>
        </section>

        <section className="mb-5">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="text-sm font-semibold text-slate-700">{t('rcv_items')}</h4>
            {rows.length > 0 && (
              <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" onClick={() => { setPicked([]); setSupplier(''); setError('') }}>
                {t('rcv_clear')}
              </button>
            )}
          </div>

          <TableScroller wrapClassName="rounded-xl border border-slate-200" className="overflow-x-auto">
            <table className="w-full min-w-[840px] text-sm">
              <thead className="table-header">
                <tr>
                  <th className="px-3 py-2.5 text-left">#</th>
                  <th className="px-3 py-2.5 text-left">{t('rlg_colCode')}</th>
                  <th className="px-3 py-2.5 text-left">{t('purchase_colProduct')}</th>
                  <th className="px-3 py-2.5 text-left">{t('pending_colPo')}</th>
                  <th className="px-3 py-2.5 text-right">{t('pending_colPending')}</th>
                  <th className="px-3 py-2.5 text-right">{t('rcv_now')}</th>
                  <th className="px-3 py-2.5 text-left">{t('rcv_after')}</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {rows.map((line, index) => {
                  const taking = tooMany(line) ? 0 : qtyOf(line)
                  const left = Math.max(0, line.pending - taking)
                  return (
                    <tr key={line.id} className="table-row">
                      <td className="px-3 py-2 text-slate-500">{index + 1}</td>
                      <td className="px-3 py-2 text-slate-600">{line.code}</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{line.name}</td>
                      <td className="px-3 py-2 text-slate-600">{line.siNo}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-700">{line.pending}</td>
                      <td className="px-3 py-2 text-right">
                        <input
                          className={`input h-9 w-24 text-right ${tooMany(line) ? '!border-brand-red' : ''}`}
                          inputMode="numeric"
                          aria-label={`${t('rcv_now')} ${line.name}`}
                          value={qty[line.id] ?? ''}
                          onChange={event => setQty({ ...qty, [line.id]: event.target.value.replace(/[^0-9]/g, '') })}
                        />
                      </td>
                      <td className="px-3 py-2">
                        <span className={left === 0 ? 'badge-green' : 'badge-orange'}>
                          {left === 0 ? t('rcv_fullyReceived') : t('rcv_leftN').replace('{n}', String(left))}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          aria-label={t('rcv_remove')}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-brand-red"
                          onClick={() => removeLine(line.id)}
                        >
                          <Trash size={16} />
                        </button>
                      </td>
                    </tr>
                  )
                })}

                <tr className="bg-neutral-50">
                  <td className="px-3 py-2 text-slate-500">{rows.length + 1}</td>
                  <td className="px-3 py-2">
                    <input
                      className="input h-9 w-32"
                      aria-label={t('rlg_colCode')}
                      placeholder={t('rcv_codePh')}
                      list="rcv-codes"
                      autoComplete="off"
                      value={code}
                      onChange={event => { setCode(event.target.value.replace(/\s/g, '')); setError('') }}
                      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addCode(code) } }}
                      onBlur={() => code && addCode(code)}
                    />
                    <datalist id="rcv-codes">
                      {codeOptions.map(option => (
                        <option key={option.value} value={option.value}>
                          {option.name} · {t('rcv_pendShort').replace('{n}', String(option.pending))}
                        </option>
                      ))}
                    </datalist>
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-400" colSpan={3}>
                    {supplier ? t('rcv_codeHint') : t('rcv_codeHintSup')}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" className="btn-secondary !px-3 !py-1.5 text-xs" onClick={() => addCode(code)}>
                      {t('common_add')}
                    </button>
                  </td>
                  <td className="px-3 py-2" colSpan={2} />
                </tr>
              </tbody>
            </table>
          </TableScroller>
        </section>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl bg-neutral-50 p-4">
            <p className="flex items-start gap-2 text-xs text-slate-500">
              <Info size={15} className="mt-0.5 shrink-0" />
              <span>{t('rcv_note2')}</span>
            </p>
            <div className="mt-3 flex gap-6">
              <div>
                <p className="text-xs text-slate-500">{t('rcv_sumLines')}</p>
                <p className="text-lg font-bold tabular-nums text-slate-800">{rows.length}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">{t('rcv_sumNow')}</p>
                <p className="text-lg font-bold tabular-nums text-slate-800">{totalQty}</p>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-600">{t('rcv_value')}</span>
              <span className="text-xl font-bold tabular-nums text-slate-900">{formatCurr(totalValue)}</span>
            </div>
            {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-brand-red">{error}</p>}
            <button type="button" className="btn-primary mt-3 h-11 w-full" disabled={saving} onClick={submit}>
              <Truck size={16} /> {saving ? t('common_saving') : t('rcv_submit')}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
