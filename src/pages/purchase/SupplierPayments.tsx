import React, { useEffect, useMemo, useState } from 'react'
import {
  PencilSimpleIcon as Edit2,
  PlusIcon as Plus,
  TrashIcon as Trash2,
  MagnifyingGlassIcon as Search,
  XIcon as X,
} from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import Modal from '../../components/Modal'
import { confirmAction } from '../../components/ConfirmDialog'
import SearchableSelect from '../../components/SearchableSelect'
import TableSkeleton from '../../components/TableSkeleton'
import TableScroller from '../../components/TableScroller'
import PeriodFilter from '../../components/PeriodFilter'
import { NoValue, ZeroAmount } from '../../components/CellValue'
import { supabase } from '../../lib/supabase'
import { todayISO } from '../../lib/utils'
import { useAuth } from '../../context/AuthContext'
import { useLang } from '../../context/LanguageContext'
import { inPeriod, periodLabel, type Period } from '../../lib/periodFilter'
import { printTable } from '../../lib/printTable'
import { supplierTransactions, txMonthTotals, txTotals, type SupplierTx, type TxKind } from '../../lib/supplierTransactions'
import { monthKeyOf } from '../../lib/supplierTargets'

/**
 * Supplier transactions: money out, commission in, goods back.
 *
 * The page used to list supplier_payments alone, which meant the owner had to
 * go to Others Income to see the commission that came back from the same
 * supplier in the same week. Both now sit in one list - the join is done in
 * lib/supplierTransactions, where it is tested.
 *
 * Two things the entry form can do that nothing else in the app could:
 * record a commission the supplier cut off a due rather than paid in cash, and
 * record either kind without leaving the page the owner is already on.
 *
 * Goods returned appear in the list but cannot be entered here. A return is a
 * damage entry, and the API will not create one through this endpoint - so the
 * Damage module stays the one place that records breakages, rather than this
 * page writing half a record and leaving inventory to disagree with it.
 */

type FormKind = 'payment' | 'commission'

const emptyForm = () => ({
  kind: 'payment' as FormKind,
  date: todayISO(),
  supplier_id: '',
  /** Commission only: whether the supplier cut it off the due or handed it over. */
  credited: false,
  amount: 0,
  account_id: '',
  notes: '',
})

export default function SupplierPayments() {
  const { t, formatCurr, formatDateShort } = useLang()
  const { user } = useAuth()

  const [payments, setPayments] = useState<any[]>([])
  const [incomes, setIncomes] = useState<any[]>([])
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [accounts, setAccounts] = useState<any[]>([])
  // Starts true so the table shows skeleton rows on the first paint rather than
  // "no records", which reads as an answer instead of as waiting.
  const [loading, setLoading] = useState(true)

  const [kindFilter, setKindFilter] = useState<'all' | TxKind>('all')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [search, setSearch] = useState('')
  const [period, setPeriod] = useState<Period>('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')

  const [showModal, setShowModal] = useState(false)
  const [editing, setEditing] = useState<SupplierTx | null>(null)
  const [form, setForm] = useState(emptyForm())
  const [saving, setSaving] = useState(false)

  useEffect(() => { void loadAll() }, [])

  async function loadAll() {
    try {
      setLoading(true)
      const [payRes, incRes, supRes, accRes] = await Promise.all([
        supabase.from('supplier_payments').select('*'),
        supabase.from('other_incomes').select('*'),
        supabase.from('suppliers').select('id, name, company_name').eq('is_active', true),
        supabase.from('accounts').select('*').eq('is_active', true).order('sort_order'),
      ])
      if (payRes.error) throw payRes.error

      setPayments(payRes.data || [])
      // Not fatal: without it the page still lists every payment, only the
      // commission and return lines go quiet.
      setIncomes(incRes.data || [])
      setSuppliers(supRes.data || [])
      setAccounts(accRes.data || [])
    } catch (error: any) {
      toast.error(error?.message || 'Failed to load transactions')
    } finally {
      setLoading(false)
    }
  }

  const rows = useMemo(
    () => supplierTransactions({ suppliers, payments, incomes }),
    [suppliers, payments, incomes]
  )

  const thisMonth = monthKeyOf(new Date())
  const month = useMemo(() => txMonthTotals(rows, thisMonth), [rows, thisMonth])

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return rows.filter(row => {
      if (kindFilter !== 'all' && row.kind !== kindFilter) return false
      if (supplierFilter && row.supplierId !== supplierFilter) return false
      if (!inPeriod(row.date, period, dateFrom, dateTo)) return false
      if (!needle) return true
      return [row.supplierName, row.note, row.account].some(value => (value || '').toLowerCase().includes(needle))
    })
  }, [rows, kindFilter, supplierFilter, period, dateFrom, dateTo, search])

  const totals = useMemo(() => txTotals(shown), [shown])

  const supplierOptions = useMemo(
    () => suppliers.map(supplier => ({ value: supplier.id, label: supplier.company_name || supplier.name || '' })),
    [suppliers]
  )
  const accountOptions = useMemo(
    () => accounts.map(account => ({ value: account.id, label: account.name })),
    [accounts]
  )

  const kindLabel: Record<TxKind, string> = {
    payment: t('supplier_kPay'),
    commission: t('supplier_kCommission'),
    return: t('supplier_kReturn'),
  }

  /** How the money moved, in the owner's words rather than the table's. */
  function howOf(row: SupplierTx): string {
    if (row.kind === 'commission' && row.credited) return t('supplier_commAdj')
    return row.account || ''
  }

  function openNew() {
    setEditing(null)
    setForm(emptyForm())
    setShowModal(true)
  }

  function openEdit(row: SupplierTx) {
    if (row.kind === 'return') {
      // The Damage module owns this row. Editing it here would change the money
      // without changing the breakage it came from.
      toast.error(t('supplier_returnReadOnly'))
      return
    }
    const source = row.source === 'payment'
      ? payments.find(item => item.id === row.rowId)
      : incomes.find(item => item.id === row.rowId)
    if (!source) return

    setEditing(row)
    setForm({
      kind: row.kind === 'payment' ? 'payment' : 'commission',
      date: String(source.date || todayISO()).slice(0, 10),
      supplier_id: String(source.supplier_id || ''),
      credited: row.kind === 'commission' ? row.credited : false,
      amount: Number(source.amount || 0),
      account_id: String(source.account_id || ''),
      notes: String(source.notes || ''),
    })
    setShowModal(true)
  }

  /** A commission cut off a due moves no money, so it names no account. */
  const needsAccount = form.kind === 'payment' || !form.credited

  async function save() {
    if (!form.supplier_id) { toast.error(t('supplier_errSup')); return }
    if (!form.amount || form.amount <= 0) { toast.error(t('supplier_errAmt')); return }
    if (needsAccount && !form.account_id) { toast.error(t('supplier_errAcc')); return }

    const supplier = suppliers.find(item => item.id === form.supplier_id)
    const supplierName = supplier?.company_name || supplier?.name || ''
    const account = accounts.find(item => item.id === form.account_id)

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
          // null, not an empty string: this is the one field that decides
          // whether the commission settles a due or lands in an account, and
          // the whole supplier ledger reads it.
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
      setShowModal(false)
      setEditing(null)
      setForm(emptyForm())
      await loadAll()
    } catch (error: any) {
      toast.error(error?.message || 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  async function remove(row: SupplierTx) {
    if (row.kind === 'return') { toast.error(t('supplier_returnReadOnly')); return }
    const ok = await confirmAction({
      title: t('supplier_removeTx'),
      message: `${kindLabel[row.kind]} · ${formatCurr(row.amount)} · ${row.supplierName}`,
      confirmText: t('common_delete', 'Delete'),
    })
    if (!ok) return

    const table = row.source === 'payment' ? 'supplier_payments' : 'other_incomes'
    const { error } = await supabase.from(table).delete().eq('id', row.rowId)
    if (error) { toast.error(error.message); return }
    toast.success(t('common_deleted', 'Deleted'))
    await loadAll()
  }

  function print() {
    printTable({
      title: t('supplier_txTitle'),
      subtitle: periodLabel(period, dateFrom, dateTo),
      columns: [
        { label: '#' },
        { label: t('common_date') },
        { label: t('supplier_spTitle') },
        { label: t('supplier_colKind') },
        { label: t('supplier_colHow') },
        { label: t('supplier_colAmount'), align: 'right' },
        { label: t('supplier_colNotes') },
      ],
      rows: shown.map((row, index) => [
        index + 1,
        row.date ? formatDateShort(row.date) : '',
        row.supplierName,
        kindLabel[row.kind],
        howOf(row),
        formatCurr(row.amount),
        row.note,
      ]),
      // The same three figures the screen shows under the table, so a printed
      // sheet can be checked against it without re-adding the column.
      totalRow: ['', '', '', '', t('supplier_colAmount'), formatCurr(totals.payment + totals.commission + totals.returns), ''],
    })
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={t('supplier_txTitle')}
        subtitle={t('supplier_txSub')}
        actions={
          <button type="button" onClick={openNew} className="btn-primary h-10">
            <Plus size={16} /> {t('supplier_newTx')}
          </button>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card label={t('supplier_kPaidM')} value={formatCurr(month.payment)} sub={monthName(thisMonth, formatDateShort)} />
        <Card
          label={t('supplier_kCommM')}
          value={formatCurr(month.commission)}
          // Both halves named, because the two are not interchangeable: one
          // reached an account, the other only lowered a due.
          sub={t('supplier_commSplit')
            .replace('{a}', formatCurr(month.commissionCredited))
            .replace('{b}', formatCurr(month.commissionCash))}
          tone="blue"
        />
        <Card label={t('supplier_kRetM')} value={formatCurr(month.returns)} sub={monthName(thisMonth, formatDateShort)} tone="red" />
      </div>

      <TableScroller
        wrapClassName="card p-0"
        className="overflow-x-auto"
        toolbar={
          <div className="flex w-full flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
              <input
                className="input h-10 py-0 pl-9 pr-8 text-sm"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder={t('supplier_txSearchPh')}
                aria-label={t('supplier_txSearchPh')}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 transition hover:bg-neutral-100 hover:text-slate-600"
                >
                  <X size={13} />
                </button>
              )}
            </div>
            <select
              className="input h-10 w-auto shrink-0"
              value={kindFilter}
              onChange={event => setKindFilter(event.target.value as 'all' | TxKind)}
            >
              <option value="all">{t('supplier_tkAll')}</option>
              <option value="payment">{t('supplier_tkPay')}</option>
              <option value="commission">{t('supplier_tkComm')}</option>
              <option value="return">{t('supplier_tkRet')}</option>
            </select>
            <div className="w-full sm:w-48">
              <SearchableSelect
                value={supplierFilter}
                onChange={setSupplierFilter}
                options={supplierOptions}
                placeholder={t('supplier_allSuppliers')}
              />
            </div>
            <PeriodFilter
              period={period} setPeriod={setPeriod}
              from={dateFrom} setFrom={setDateFrom}
              to={dateTo} setTo={setDateTo}
              onPrint={print}
            />
          </div>
        }
      >
        <table className="w-full min-w-[980px] text-sm">
          <thead className="table-header">
            <tr>
              <th className="px-4 py-3 text-left" style={{ width: 48 }}>#</th>
              <th className="px-4 py-3 text-left">{t('common_date')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_spTitle')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colKind')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colHow')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colAmount')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colNotes')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colActions')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && <TableSkeleton rows={6} cols={8} />}
            {!loading && shown.map((row, index) => (
              <tr key={row.id} className="table-row">
                <td className="px-4 py-2.5 font-medium text-slate-500">{index + 1}</td>
                <td className="px-4 py-2.5 text-slate-600">{row.date ? formatDateShort(row.date) : <NoValue />}</td>
                <td className="px-4 py-2.5 font-medium text-slate-800">{row.supplierName || <NoValue />}</td>
                <td className="px-4 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${kindTone(row.kind)}`}>
                    {kindLabel[row.kind]}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-slate-500">{howOf(row) || <NoValue />}</td>
                <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${row.kind === 'payment' ? 'text-slate-800' : 'text-brand-green'}`}>
                  {row.amount === 0 ? <ZeroAmount /> : formatCurr(row.amount)}
                </td>
                <td className="px-4 py-2.5 text-slate-500">{row.note || <NoValue />}</td>
                <td className="px-4 py-2.5 text-right">
                  {row.kind === 'return' ? (
                    <span className="text-xs text-slate-400">{t('supplier_fromDamage')}</span>
                  ) : (
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => openEdit(row)} aria-label={t('supplier_edit')} className="icon-btn">
                        <Edit2 size={14} />
                      </button>
                      <button type="button" onClick={() => void remove(row)} aria-label={t('supplier_removeTx')} className="icon-btn text-brand-red">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {!loading && shown.length === 0 && (
              <tr><td colSpan={8} className="py-10 text-center text-slate-400">{t('supplier_noTx')}</td></tr>
            )}
          </tbody>
        </table>
      </TableScroller>

      {!loading && shown.length > 0 && (
        <p className="mt-3 text-xs text-slate-500">
          {t('supplier_txTotLine')
            .replace('{n}', String(totals.count))
            .replace('{p}', formatCurr(totals.payment))
            .replace('{c}', formatCurr(totals.commission))}
          {totals.returns > 0 && t('supplier_txTotRet').replace('{r}', formatCurr(totals.returns))}
        </p>
      )}

      <Modal
        isOpen={showModal}
        onClose={() => { setShowModal(false); setEditing(null) }}
        title={editing ? t('supplier_editTx') : t('supplier_newTx')}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-500">{t('supplier_txModalSub')}</p>

          {/* The kind is fixed once saved: moving a row between the two tables
              is a delete and an insert, not an edit, and doing it silently
              behind this control would lose the row's own history. */}
          {!editing && (
            <div>
              <label className="label">{t('supplier_whatHappened')}</label>
              <div className="grid grid-cols-2 gap-2">
                <KindChoice
                  active={form.kind === 'payment'}
                  onClick={() => setForm({ ...form, kind: 'payment', credited: false })}
                  title={t('supplier_kPayL')}
                  hint={t('supplier_kPayH')}
                />
                <KindChoice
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

          {/* The choice nothing else in the app could express. A commission the
              supplier cut off a due settles part of the bill and no money
              moves; one they hand over lands in an account and leaves the bill
              where it was. Until now the Others Income form required an
              account, so only the second kind could be recorded at all. */}
          {form.kind === 'commission' && (
            <div>
              <label className="label">{t('supplier_howGot')}</label>
              <div className="grid grid-cols-2 gap-2">
                <KindChoice
                  active={form.credited}
                  onClick={() => setForm({ ...form, credited: true, account_id: '' })}
                  title={t('supplier_hAdj')}
                  hint={t('supplier_hAdjH')}
                />
                <KindChoice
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

          {/* Said before saving, not after: a credited commission does not
              appear in any cash account, and an owner who went looking for it
              on the Balance page would think the save had failed. */}
          {form.kind === 'commission' && form.credited && (
            <p className="rounded-lg bg-neutral-50 p-3 text-xs text-slate-600">{t('supplier_commNote')}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => { setShowModal(false); setEditing(null) }}>
              {t('common_cancel', 'Cancel')}
            </button>
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void save()}>
              {t('supplier_saveTx')}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

function Card({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'red' | 'blue' }) {
  const colour = tone === 'red' ? 'text-brand-red' : tone === 'blue' ? 'text-brand-blue' : 'text-slate-800'
  return (
    <div className="card">
      <p className="text-[13px] font-medium text-slate-600">{label}</p>
      <p className={`mt-1.5 text-[22px] font-bold tabular-nums ${colour}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  )
}

function KindChoice({ active, onClick, title, hint }: { active: boolean; onClick: () => void; title: string; hint: string }) {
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

function kindTone(kind: TxKind) {
  if (kind === 'payment') return 'bg-neutral-100 text-slate-700'
  if (kind === 'commission') return 'bg-blue-50 text-brand-blue'
  return 'bg-red-50 text-brand-red'
}

/** "November 2026" from a "2026-11" key, through the language's own formatter. */
function monthName(monthKey: string, formatDateShort: (date: string) => string) {
  return formatDateShort(`${monthKey}-01`)
}
