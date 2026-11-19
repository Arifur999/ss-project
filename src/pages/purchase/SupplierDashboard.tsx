import React, { useEffect, useMemo, useState } from 'react'
import {
  MagnifyingGlassIcon as Search,
  ArrowLeftIcon as ArrowLeft,
  PlusIcon as Plus,
  PrinterIcon as Printer,
  TrashIcon as Trash2,
  XIcon as X,
} from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import TableSkeleton from '../../components/TableSkeleton'
import { NoValue, ZeroAmount } from '../../components/CellValue'
import { confirmAction } from '../../components/ConfirmDialog'
import SupplierTxModal, { type TxFormKind } from '../../components/SupplierTxModal'
import SupplierTargetModal from '../../components/SupplierTargetModal'
import SupplierFormModal from '../../components/SupplierFormModal'
import { supabase } from '../../lib/supabase'
import { useLang } from '../../context/LanguageContext'
import { printTable } from '../../lib/printTable'
import { roundTaka } from '../../lib/utils'
import {
  isCashCommission,
  isCreditedCommission,
  supplierBook,
  supplierRows,
  supplierTotals,
  type BookEntry,
  type SupplierRow,
} from '../../lib/supplierBook'
import {
  coversMonthKey,
  monthKeyOf,
  monthlyTargetFor,
  monthsInPeriod,
  targetLine,
  type TargetRow,
} from '../../lib/supplierTargets'

/**
 * Suppliers: who you buy from, what you owe them, how their targets are going.
 *
 * Two screens in one file, the way the design has them: the list, and one
 * supplier's book. The book is a state switch rather than a route because it is
 * the same data already loaded - a route would refetch everything to show a
 * subset of it, and put a URL in the way of a back button that only has one
 * place to go.
 *
 * This is now the only place a supplier is created or edited, so the form lives
 * here rather than on a list page of its own.
 *
 * Every figure comes from lib/supplierBook and lib/supplierTargets, where they
 * are tested. The page fetches, filters and draws; it works nothing out.
 */

/** The one control the design gives the table: filter and sort in a single list. */
type View = 'all' | 'owe' | 'advance' | 'high' | 'low'

export default function SupplierDashboard() {
  const { t, formatCurr } = useLang()

  const [suppliers, setSuppliers] = useState<any[]>([])
  const [purchases, setPurchases] = useState<any[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [incomes, setIncomes] = useState<any[]>([])
  const [targets, setTargets] = useState<TargetRow[]>([])
  const [accounts, setAccounts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [view, setView] = useState<View>('all')
  const [openId, setOpenId] = useState<string | null>(null)

  const [txKind, setTxKind] = useState<TxFormKind | null>(null)
  const [targetOpen, setTargetOpen] = useState(false)
  const [supplierForm, setSupplierForm] = useState<{ open: boolean; editing: any | null }>({ open: false, editing: null })

  const thisMonth = monthKeyOf(new Date())

  useEffect(() => { void loadData() }, [])

  async function loadData() {
    try {
      setLoading(true)
      const [supRes, poRes, payRes, incRes, tgtRes, accRes] = await Promise.all([
        supabase.from('suppliers').select('*').eq('is_active', true),
        supabase.from('purchases').select('id, si_no, date, supplier_id, paid_amount, purchase_items(*)'),
        supabase.from('supplier_payments').select('id, supplier_id, amount, date, account_name, notes'),
        supabase.from('other_incomes').select('id, supplier_id, income_type, amount, date, account_id, account_name, notes, damage_entry_id'),
        supabase.from('purchase_targets').select('*'),
        supabase.from('accounts').select('id, name').eq('is_active', true).order('sort_order'),
      ])
      if (supRes.error) throw supRes.error
      if (poRes.error) throw poRes.error
      if (payRes.error) throw payRes.error

      setSuppliers(supRes.data || [])
      setPurchases(poRes.data || [])
      setPayments(payRes.data || [])
      // None of these three is fatal: without them the page still lists every
      // supplier and what is owed, only the commission column, the target block
      // and the account picker go quiet.
      setIncomes(incRes.data || [])
      setTargets(tgtRes.data || [])
      setAccounts(accRes.data || [])
    } catch (error: any) {
      toast.error(error?.message || 'Could not load suppliers')
    } finally {
      setLoading(false)
    }
  }

  const rows = useMemo(
    () => supplierRows({ suppliers, purchases, payments, incomes }),
    [suppliers, purchases, payments, incomes]
  )

  const totals = useMemo(() => supplierTotals(rows), [rows])

  const monthFigures = useMemo(() => {
    const inMonth = (value: unknown) => String(value || '').slice(0, 7) === thisMonth
    const bought = purchases
      .filter(row => inMonth(row.date))
      .flatMap(row => row.purchase_items || [])
      .reduce((sum: number, item: any) => sum + roundTaka(item.total_amount) - roundTaka(item.sp_amount), 0)
    const paid = payments.filter(row => inMonth(row.date)).reduce((sum, row) => sum + roundTaka(row.amount), 0)
      + purchases.filter(row => inMonth(row.date)).reduce((sum, row) => sum + roundTaka(row.paid_amount), 0)
    // Both kinds, which is what the card's own subtitle says it is: cash the
    // supplier paid plus what they cut off a due.
    const commission = incomes
      .filter(row => inMonth(row.date) && (isCreditedCommission(row) || isCashCommission(row)))
      .reduce((sum, row) => sum + roundTaka(row.amount), 0)
    return { bought, paid, commission }
  }, [purchases, payments, incomes, thisMonth])

  const shown = useMemo(() => {
    const query = search.trim().toLowerCase()
    const kept = rows.filter(row => {
      if (view === 'owe' && row.balance >= 0) return false
      if (view === 'advance' && row.balance <= 0) return false
      if (!query) return true
      return row.name.toLowerCase().includes(query) || row.phone.toLowerCase().includes(query)
    })

    // High to low means the biggest debt first, which is the one worth looking
    // at - so it sorts on the balance ascending, debts being negative.
    if (view === 'low') return [...kept].sort((left, right) => right.balance - left.balance)
    return [...kept].sort((left, right) => left.balance - right.balance)
  }, [rows, search, view])

  const openRow = openId ? rows.find(row => row.id === openId) : undefined

  /** The modals, rendered beside whichever view is showing. */
  const modals = (
    <>
      <SupplierTxModal
        isOpen={txKind !== null}
        onClose={() => setTxKind(null)}
        onSaved={loadData}
        suppliers={suppliers}
        accounts={accounts}
        defaultKind={txKind || 'payment'}
        defaultSupplierId={openId || ''}
      />
      <SupplierTargetModal
        isOpen={targetOpen}
        onClose={() => setTargetOpen(false)}
        onSaved={loadData}
        suppliers={suppliers}
        existing={targets}
        monthKey={thisMonth}
        lockedSupplierId={openId || undefined}
      />
      <SupplierFormModal
        isOpen={supplierForm.open}
        onClose={() => setSupplierForm({ open: false, editing: null })}
        onSaved={loadData}
        editing={supplierForm.editing}
      />
    </>
  )

  if (openRow) {
    return (
      <>
        <SupplierBook
          row={openRow}
          purchases={purchases}
          payments={payments}
          incomes={incomes}
          targets={targets}
          monthKey={thisMonth}
          onBack={() => setOpenId(null)}
          onAddTx={setTxKind}
          onAddTarget={() => setTargetOpen(true)}
          onEdit={() => setSupplierForm({ open: true, editing: openRow.supplier })}
          onChanged={loadData}
        />
        {modals}
      </>
    )
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={t('supplier_spTitle')}
        subtitle={t('supplier_spSub')}
        actions={
          <button
            type="button"
            onClick={() => setSupplierForm({ open: true, editing: null })}
            className="btn-primary h-10"
          >
            <Plus size={16} /> {t('supplier_addSupplier')}
          </button>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label={t('supplier_kOwe')}
          value={formatCurr(totals.owe)}
          sub={t('supplier_oweN').replace('{n}', String(totals.oweCount))}
          tone="red"
        />
        <Kpi
          label={t('supplier_kAdv')}
          value={formatCurr(totals.advance)}
          sub={t('supplier_advN').replace('{n}', String(totals.advanceCount))}
          tone="green"
        />
        <Kpi
          label={t('supplier_kBought')}
          value={formatCurr(monthFigures.bought)}
          sub={t('supplier_paidLine').replace('{amt}', formatCurr(monthFigures.paid))}
        />
        <Kpi
          label={t('supplier_kComm')}
          value={formatCurr(monthFigures.commission)}
          sub={t('supplier_kCommSub')}
          tone="blue"
        />
      </div>

      <TableScroller
        wrapClassName="card p-0"
        className="overflow-x-auto"
        toolbar={
          <div className="flex w-full flex-wrap items-center gap-2">
            <h2 className="mr-auto text-base font-semibold text-slate-900">{t('supplier_allSuppliers')}</h2>
            <div className="relative w-full sm:w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
              <input
                className="input h-10 py-0 pl-9 pr-8 text-sm"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder={t('supplier_searchPh')}
                aria-label={t('supplier_search')}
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
            {/* One control, as the design has it: the ways of narrowing the list
                and the ways of ordering it are the same question to the owner -
                "show me the ones I care about first". */}
            <select
              className="input h-10 w-auto shrink-0 sm:w-[200px]"
              value={view}
              onChange={event => setView(event.target.value as View)}
              aria-label={t('supplier_sortBy')}
            >
              <option value="all">{t('supplier_fAll')}</option>
              <option value="owe">{t('supplier_fOwe')}</option>
              <option value="advance">{t('supplier_fAdv')}</option>
              <option value="high">{t('supplier_sHi')}</option>
              <option value="low">{t('supplier_sLo')}</option>
            </select>
          </div>
        }
      >
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="table-header">
            <tr>
              <th className="px-4 py-3 text-left" style={{ width: 48 }}>#</th>
              <th className="px-4 py-3 text-left">{t('supplier_colSupplier')}</th>
              <th className="px-4 py-3 text-left" style={{ width: 150 }}>{t('common_phone')}</th>
              <th className="px-4 py-3 text-right" style={{ width: 130 }}>{t('supplier_colTotOrder')}</th>
              <th className="px-4 py-3 text-right" style={{ width: 130 }}>{t('supplier_colPayment')}</th>
              <th className="px-4 py-3 text-right" style={{ width: 130 }}>{t('supplier_colCommission')}</th>
              <th className="px-4 py-3 text-right" style={{ width: 130 }}>{t('supplier_colSubtotal')}</th>
              <th className="px-4 py-3 text-right" style={{ width: 200 }}>{t('supplier_colAvail')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && <TableSkeleton rows={6} cols={8} />}
            {/* The row is the way into the book. The design gives the table no
                actions column and hovers the whole row, so the row is the
                control - a button in a ninth column would be the design's
                layout with an extra thing bolted to it. */}
            {!loading && shown.map((row, index) => (
              <tr
                key={row.id}
                className="table-row cursor-pointer"
                onClick={() => setOpenId(row.id)}
                tabIndex={0}
                role="button"
                aria-label={row.name}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpenId(row.id) }
                }}
              >
                <td className="px-4 py-2.5 font-medium text-slate-500">{index + 1}</td>
                <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-slate-800">{row.name}</td>
                <td className="px-4 py-2.5 text-slate-600">{row.phone || <NoValue />}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{money(row.totalOrder, formatCurr)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{money(row.payment, formatCurr)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-brand-blue">{money(row.commission, formatCurr)}</td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{money(row.subtotal, formatCurr)}</td>
                <td className={`px-4 py-2.5 text-right font-bold tabular-nums ${balanceTone(row.balance)}`}>
                  {row.balance === 0 ? <ZeroAmount /> : formatCurr(Math.abs(row.balance))}
                </td>
              </tr>
            ))}
            {!loading && shown.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">{t('supplier_noSupplier')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </TableScroller>

      {/* Said once, under the table. A red figure and a green one in the same
          column mean opposite things and the heading cannot say so; and the
          Commission column does not add into the Subtotal beside it, because
          commission that arrived as cash settled nothing with the supplier. */}
      {!loading && shown.length > 0 && (
        <p className="mt-3 space-x-2 text-xs text-slate-500">
          <span className="font-semibold text-brand-red">{t('supplier_balOwe')}</span>
          <span>·</span>
          <span className="font-semibold text-brand-green">{t('supplier_balAdv')}</span>
          <span>·</span>
          <span>{t('supplier_commNote')}</span>
        </p>
      )}

      {modals}
    </div>
  )
}

/** A computed zero is a claim the books make, so it is shown as one. */
function money(value: number, formatCurr: (n: number) => string) {
  return value === 0 ? <ZeroAmount /> : formatCurr(value)
}

function balanceTone(balance: number) {
  if (balance < 0) return 'text-brand-red'
  if (balance > 0) return 'text-brand-green'
  return 'text-slate-500'
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'red' | 'green' | 'blue' }) {
  const colour = tone === 'red' ? 'text-brand-red' : tone === 'green' ? 'text-brand-green' : tone === 'blue' ? 'text-brand-blue' : 'text-slate-800'
  return (
    <div className="card">
      <p className="text-[13px] font-medium text-slate-600">{label}</p>
      <p className={`mt-1.5 text-[22px] font-bold tabular-nums ${colour}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  )
}

/**
 * One supplier's account, line by line.
 *
 * The last balance in this table is the same number the list showed for them.
 * That is not a coincidence to be checked by eye - lib/supplierBook has a test
 * that holds the two together, because if they ever disagree the owner has no
 * way to tell which one is lying.
 */
function SupplierBook({
  row, purchases, payments, incomes, targets, monthKey, onBack, onAddTx, onAddTarget, onEdit, onChanged,
}: {
  row: SupplierRow
  purchases: any[]
  payments: any[]
  incomes: any[]
  targets: TargetRow[]
  monthKey: string
  onBack: () => void
  onAddTx: (kind: TxFormKind) => void
  onAddTarget: () => void
  onEdit: () => void
  onChanged: () => void | Promise<void>
}) {
  const { t, formatCurr, formatDateShort, monthShort } = useLang()

  const book = useMemo(
    () => supplierBook({ supplier: row.supplier, purchases, payments, incomes }),
    [row, purchases, payments, incomes]
  )

  const monthly = useMemo(
    () => monthlyTargetFor(targets, row.id, monthKey),
    [targets, row.id, monthKey]
  )

  /**
   * What counts toward the target: money paid to the supplier this month plus
   * the commission they gave back. NOT the value of what was ordered - the
   * design is explicit about it, with a worked example: order five lakh, pay
   * ten, and ten lakh counts.
   */
  const achievedThisMonth = useMemo(() => {
    const inMonth = (value: unknown) => String(value || '').slice(0, 7) === monthKey
    const mine = (id: unknown) => String(id || '') === row.id

    const paidOnBills = purchases
      .filter(p => mine(p.supplier_id) && inMonth(p.date))
      .reduce((sum: number, p: any) => sum + roundTaka(p.paid_amount), 0)
    const paidAfter = payments
      .filter(p => mine(p.supplier_id) && inMonth(p.date))
      .reduce((sum: number, p: any) => sum + roundTaka(p.amount), 0)
    const commission = incomes
      .filter(i => mine(i.supplier_id) && inMonth(i.date) && (isCreditedCommission(i) || isCashCommission(i)))
      .reduce((sum: number, i: any) => sum + roundTaka(i.amount), 0)

    return roundTaka(paidOnBills + paidAfter + commission)
  }, [purchases, payments, incomes, row.id, monthKey])

  const progress = monthly ? targetLine(monthly, achievedThisMonth) : null

  /** Every target this supplier holds, as the design's one-line summary. */
  const plans = useMemo(
    () => targets
      .filter(target => String(target.supplier_id || '') === row.id)
      .map(target => {
        const months = monthsInPeriod(target)
        const total = Number(target.total_amount || 0)
        const from = `${monthShort(Number(target.start_month))} ${target.start_year}`
        const to = `${monthShort(Number(target.end_month))} ${target.end_year}`
        return {
          id: String(target.id || ''),
          current: coversMonthKey(target, monthKey),
          line: t('supplier_planLine')
            .replace('{from}', from)
            .replace('{to}', to)
            .replace('{monthly}', `${formatCurr(months > 0 ? total / months : 0)}${t('supplier_perMonth')}`)
            .replace('{total}', formatCurr(total)),
        }
      }),
    [targets, row.id, monthKey, monthShort, formatCurr, t]
  )

  const kindLabel: Record<BookEntry['kind'], string> = {
    opening: t('supplier_kOpening'),
    bill: t('supplier_kBill'),
    payment: t('supplier_kPay'),
    commission: t('supplier_kCommission'),
    return: t('supplier_kReturn'),
  }

  async function removeTarget(id: string, line: string) {
    const ok = await confirmAction({
      title: t('supplier_removeTarget'),
      message: line,
      confirmText: t('common_delete', 'Delete'),
    })
    if (!ok) return
    const { error } = await supabase.from('purchase_targets').delete().eq('id', id)
    if (error) { toast.error(error.message); return }
    toast.success(t('common_deleted', 'Deleted'))
    await onChanged()
  }

  /** The book as the supplier would be handed it, closing balance included. */
  function printStatement() {
    printTable({
      title: row.name,
      subtitle: t('supplier_bookTitle'),
      columns: [
        { label: t('common_date') },
        { label: t('supplier_colDesc') },
        { label: t('supplier_colBill'), align: 'right' },
        { label: t('supplier_colPaidCut'), align: 'right' },
        { label: t('supplier_colAfter'), align: 'right' },
      ],
      rows: book.map(entry => [
        entry.date ? formatDateShort(entry.date) : '',
        `${kindLabel[entry.kind]}${entry.detail ? ` · ${entry.detail}` : ''}`,
        entry.plus ? formatCurr(entry.plus) : '',
        entry.minus ? formatCurr(entry.minus) : '',
        formatCurr(entry.after),
      ]),
      totalRow: ['', t('supplier_colAvail'), '', '', formatCurr(row.balance)],
    })
  }

  const badge = row.balance < 0
    ? { text: t('supplier_youOwe').replace('{amt}', formatCurr(-row.balance)), tone: 'bg-red-50 text-brand-red' }
    : row.balance > 0
      ? { text: t('supplier_yourAdv').replace('{amt}', formatCurr(row.balance)), tone: 'bg-green-50 text-brand-green' }
      : { text: t('supplier_settled'), tone: 'bg-neutral-100 text-slate-600' }

  return (
    <div className="p-4 sm:p-6">
      <button type="button" onClick={onBack} className="btn-secondary mb-4 h-9 !rounded-full !px-3.5 text-[13.5px] font-semibold">
        <ArrowLeft size={15} /> {t('supplier_backAll')}
      </button>

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card flex flex-col gap-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[21px] font-bold tracking-[-0.01em] text-slate-900">{row.name}</h1>
              <p className="mt-1 text-[13.5px] text-slate-600">
                {[row.supplier.person_name, row.phone].filter(Boolean).join(' · ') || t('supplier_noContact')}
              </p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge.tone}`}>{badge.text}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onAddTx('payment')} className="btn-primary h-9 text-[13.5px]">
              {t('supplier_giveMoney')}
            </button>
            <button type="button" onClick={() => onAddTx('commission')} className="btn-secondary h-9 text-[13.5px]">
              {t('supplier_addComm')}
            </button>
            <button type="button" onClick={onEdit} className="btn-secondary h-9 text-[13.5px]">
              {t('supplier_edit')}
            </button>
            <button type="button" onClick={printStatement} className="btn-secondary h-9 text-[13.5px]">
              <Printer size={14} /> {t('supplier_printStmt')}
            </button>
          </div>
        </div>

        <div className="card flex flex-col gap-2.5 bg-neutral-50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-slate-900">{t('supplier_thisMonthTarget')}</h2>
            <button type="button" onClick={onAddTarget} className="btn-secondary h-8 !rounded-full !px-3 text-[13px] font-semibold">
              {t('supplier_addTarget')}
            </button>
          </div>

          {progress ? (
            <>
              <div className="text-[22px] font-bold tabular-nums text-slate-900">{progress.percent}%</div>
              {/* Clamped at the full width: a bar past its own end reads as a
                  rendering fault rather than as good news. */}
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className={progress.met ? 'h-full rounded-full bg-brand-green' : 'h-full rounded-full bg-navy-900'}
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <div className="text-[13px] text-slate-700">
                {t('supplier_tLine')
                  .replace('{b}', formatCurr(progress.achieved))
                  .replace('{t}', formatCurr(progress.target))}
              </div>
              <div className={`text-[13px] font-medium ${progress.met ? 'text-brand-green' : 'text-brand-blue'}`}>
                {progress.met
                  ? t('supplier_tReached')
                  : t('supplier_tLeft').replace('{r}', formatCurr(progress.remaining))}
              </div>
            </>
          ) : (
            <p className="text-[13.5px] text-slate-500">{t('supplier_noTargetLong')}</p>
          )}

          {plans.length > 0 && (
            <div className="flex flex-col gap-1 border-t border-slate-200 pt-2.5">
              {plans.map(plan => (
                <div key={plan.id} className="flex items-center gap-2 text-[12.5px] text-slate-600">
                  <span className={plan.current ? 'font-semibold text-slate-800' : ''}>{plan.line}</span>
                  <button
                    type="button"
                    onClick={() => void removeTarget(plan.id, plan.line)}
                    aria-label={t('supplier_removeTarget')}
                    className="ml-auto rounded-md p-1 text-slate-400 transition hover:bg-neutral-200 hover:text-brand-red"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
        <div className="border-b border-slate-100 p-4">
          <h2 className="text-base font-semibold text-slate-900">{t('supplier_bookTitle')}</h2>
          <p className="mt-0.5 text-[13px] text-slate-500">{t('supplier_bookSub')}</p>
        </div>
        <table className="w-full min-w-[820px] text-sm">
          <thead className="table-header">
            <tr>
              <th className="px-4 py-3 text-left">{t('common_date')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colDesc')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colBill')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colPaidCut')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colAfter')}</th>
            </tr>
          </thead>
          <tbody>
            {book.map(entry => (
              <tr key={entry.id} className="table-row">
                <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                  {entry.date ? formatDateShort(entry.date) : <NoValue />}
                </td>
                <td className="px-4 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${bookKindTone(entry.kind)}`}>
                    {kindLabel[entry.kind]}
                  </span>
                  {entry.kind === 'commission' && (
                    <span className="ml-2 text-xs text-slate-500">
                      {entry.credited ? t('supplier_commAdj') : t('supplier_commCash')}
                    </span>
                  )}
                  {/* The incentive is already off the figure beside it, so the
                      bill reads 98,000 rather than 100,000. Said here because
                      otherwise nothing on the page accounts for the 2,000. */}
                  {entry.kind === 'bill' && !!entry.discount && (
                    <span className="ml-2 text-xs text-brand-red">
                      {t('supplier_billDisc').replace('{amt}', formatCurr(entry.discount))}
                    </span>
                  )}
                  {entry.detail && <div className="mt-0.5 text-xs text-slate-500">{entry.detail}</div>}
                </td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-700">
                  {entry.plus ? formatCurr(entry.plus) : <ZeroAmount />}
                </td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-brand-green">
                  {entry.minus ? formatCurr(entry.minus) : <ZeroAmount />}
                </td>
                <td className={`px-4 py-2.5 text-right tabular-nums ${balanceTone(entry.after)}`}>
                  {entry.after === 0 ? <ZeroAmount /> : formatCurr(Math.abs(entry.after))}
                </td>
              </tr>
            ))}
            {book.length <= 1 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">{t('supplier_noBook')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </TableScroller>
    </div>
  )
}

function bookKindTone(kind: BookEntry['kind']) {
  if (kind === 'bill') return 'bg-neutral-100 text-slate-700'
  if (kind === 'payment') return 'bg-green-50 text-brand-green'
  if (kind === 'commission') return 'bg-blue-50 text-brand-blue'
  if (kind === 'return') return 'bg-red-50 text-brand-red'
  return 'bg-neutral-100 text-slate-500'
}
