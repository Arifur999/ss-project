import React, { useEffect, useMemo, useState } from 'react'
import {
  MagnifyingGlassIcon as Search,
  ArrowLeftIcon as ArrowLeft,
  BookOpenIcon as BookOpen,
  XIcon as X,
  PlusIcon as Plus,
  PrinterIcon as Printer,
} from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import TableSkeleton from '../../components/TableSkeleton'
import { NoValue, ZeroAmount } from '../../components/CellValue'
import { supabase } from '../../lib/supabase'
import { useLang } from '../../context/LanguageContext'
import { monthKeyOf, monthlyTargetFor, targetLine } from '../../lib/supplierTargets'
import {
  isCashCommission,
  isCreditedCommission,
  supplierBook,
  supplierRows,
  supplierTotals,
  type BookEntry,
  type SupplierRow,
} from '../../lib/supplierBook'
import { roundTaka } from '../../lib/utils'
import { printTable } from '../../lib/printTable'
import SupplierTxModal, { type TxFormKind } from '../../components/SupplierTxModal'

type Filter = 'all' | 'owe' | 'advance'
type Sort = 'high' | 'low'

/**
 * Suppliers: who you buy from, what you owe them, how their targets are going.
 *
 * Two screens in one file, the way the design has them: the list, and one
 * supplier's book. The book is a state switch rather than a route because it is
 * the same data already loaded - a route would refetch everything to show a
 * subset of it, and put a URL in the way of a back button that only has one
 * place to go.
 *
 * Every figure here comes from lib/supplierBook, where it is tested. The page
 * fetches, filters and draws; it works nothing out.
 */
export default function SupplierDashboard() {
  const { t, formatCurr } = useLang()

  const [suppliers, setSuppliers] = useState<any[]>([])
  const [purchases, setPurchases] = useState<any[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [incomes, setIncomes] = useState<any[]>([])
  const [targets, setTargets] = useState<any[]>([])
  const [accounts, setAccounts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [sort, setSort] = useState<Sort>('high')
  const [openId, setOpenId] = useState<string | null>(null)
  // Which kind the book's button asked for, so the modal opens on it.
  const [txKind, setTxKind] = useState<TxFormKind | null>(null)

  useEffect(() => { void loadData() }, [])

  async function loadData() {
    try {
      setLoading(true)
      const [supRes, poRes, payRes, incRes, tgtRes, accRes] = await Promise.all([
        supabase.from('suppliers').select('*').eq('is_active', true),
        supabase.from('purchases').select('id, si_no, date, supplier_id, paid_amount, purchase_items(*)'),
        supabase.from('supplier_payments').select('id, supplier_id, amount, date, account_name, notes'),
        // Commission and returns both live here. Which is which is decided in
        // lib/supplierBook, not by the query.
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
      // Neither is fatal: without them the page still lists every supplier and
      // what is owed, only the commission column and the target line go quiet.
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

  // This month, as the stored dates are written, so no Date object can shift a
  // row into the month next door.
  const thisMonth = monthKeyOf(new Date())

  const monthFigures = useMemo(() => {
    const inMonth = (value: unknown) => String(value || '').slice(0, 7) === thisMonth
    const bought = purchases
      .filter(row => inMonth(row.date))
      .flatMap(row => row.purchase_items || [])
      .reduce((sum: number, item: any) => sum + roundTaka(item.total_amount), 0)
    const paid = payments.filter(row => inMonth(row.date)).reduce((sum, row) => sum + roundTaka(row.amount), 0)
    // Both kinds, which is what the card's own subtitle says it is: cash the
    // supplier paid plus what they cut off a due.
    const commission = incomes
      .filter(row => inMonth(row.date) && (isCreditedCommission(row) || isCashCommission(row)))
      .reduce((sum, row) => sum + roundTaka(row.amount), 0)
    return { bought, paid, commission }
  }, [purchases, payments, incomes, thisMonth])

  const shown = useMemo(() => {
    const query = search.trim().toLowerCase()
    return rows
      .filter(row => {
        if (filter === 'owe' && row.balance >= 0) return false
        if (filter === 'advance' && row.balance <= 0) return false
        if (!query) return true
        return row.name.toLowerCase().includes(query) || row.phone.toLowerCase().includes(query)
      })
      // High to low means the biggest debt first, which is the one worth
      // looking at - so it sorts on the balance ascending, debts being negative.
      .sort((left, right) => (sort === 'high' ? left.balance - right.balance : right.balance - left.balance))
  }, [rows, search, filter, sort])

  const openRow = openId ? rows.find(row => row.id === openId) : undefined

  // The modal is rendered next to whichever view is showing, so a payment
  // entered from inside one supplier's book lands back in that book.
  const txModal = (
    <SupplierTxModal
      isOpen={txKind !== null}
      onClose={() => setTxKind(null)}
      onSaved={loadData}
      suppliers={suppliers}
      accounts={accounts}
      defaultKind={txKind || 'payment'}
      defaultSupplierId={openId || ''}
    />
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
        />
        {txModal}
      </>
    )
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={t('supplier_spTitle')}
        subtitle={t('supplier_spSub')}
        actions={
          <button type="button" onClick={() => setTxKind('payment')} className="btn-primary h-10">
            <Plus size={16} /> {t('supplier_addTx')}
          </button>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          label={t('supplier_kOwe')}
          value={formatCurr(totals.owe)}
          sub={t('supplier_countN').replace('{n}', String(totals.oweCount))}
          tone="red"
        />
        <Kpi
          label={t('supplier_kAdv')}
          value={formatCurr(totals.advance)}
          sub={t('supplier_countN').replace('{n}', String(totals.advanceCount))}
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
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
              <input
                className="input h-10 py-0 pl-9 pr-8 text-sm"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder={t('supplier_searchPh')}
                aria-label={t('supplier_searchPh')}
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
              value={filter}
              onChange={event => setFilter(event.target.value as Filter)}
              title={t('supplier_allSuppliers')}
            >
              <option value="all">{t('supplier_fAll')}</option>
              <option value="owe">{t('supplier_fOwe')}</option>
              <option value="advance">{t('supplier_fAdv')}</option>
            </select>
            <select
              className="input h-10 w-auto shrink-0"
              value={sort}
              onChange={event => setSort(event.target.value as Sort)}
            >
              <option value="high">{t('supplier_sHi')}</option>
              <option value="low">{t('supplier_sLo')}</option>
            </select>
          </div>
        }
      >
        <table className="w-full min-w-[980px] text-sm">
          <thead className="table-header">
            <tr>
              <th className="px-4 py-3 text-left" style={{ width: 48 }}>#</th>
              <th className="px-4 py-3 text-left">{t('supplier_spTitle')}</th>
              <th className="px-4 py-3 text-left">{t('common_phone')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colTotOrder')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colPayment')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colCommission')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colSubtotal')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colAvail')}</th>
              <th className="px-4 py-3 text-right" />
            </tr>
          </thead>
          <tbody>
            {loading && <TableSkeleton rows={6} cols={9} />}
            {!loading && shown.map((row, index) => (
              <tr key={row.id} className="table-row">
                <td className="px-4 py-2.5 font-medium text-slate-500">{index + 1}</td>
                <td className="px-4 py-2.5 font-semibold text-slate-800">{row.name}</td>
                <td className="px-4 py-2.5 text-slate-500">{row.phone || <NoValue />}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{money(row.totalOrder, formatCurr)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{money(row.payment, formatCurr)}</td>
                {/* Both kinds, so the figure matches the Other Income page the
                    owner entered it on. Only the credited part is in the
                    subtotal beside it - the footnote under the table says so. */}
                <td className="px-4 py-2.5 text-right tabular-nums text-brand-blue">{money(row.commission, formatCurr)}</td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{money(row.subtotal, formatCurr)}</td>
                <td className={`px-4 py-2.5 text-right font-bold tabular-nums ${balanceTone(row.balance)}`}>
                  {row.balance === 0 ? <ZeroAmount /> : formatCurr(Math.abs(row.balance))}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => setOpenId(row.id)}
                    className="btn-secondary h-8 whitespace-nowrap !px-3 text-xs"
                  >
                    <BookOpen size={14} /> {t('supplier_viewBook')}
                  </button>
                </td>
              </tr>
            ))}
            {!loading && shown.length === 0 && (
              <tr>
                <td colSpan={9} className="py-10 text-center text-slate-400">{t('supplier_noSupplier')}</td>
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

      {txModal}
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
function SupplierBook({ row, purchases, payments, incomes, targets, monthKey, onBack, onAddTx }: {
  row: SupplierRow
  purchases: any[]
  payments: any[]
  incomes: any[]
  targets: any[]
  monthKey: string
  onBack: () => void
  /** Opens the shared entry form on the kind pressed, for this supplier. */
  onAddTx: (kind: TxFormKind) => void
}) {
  const { t, formatCurr, formatDateShort } = useLang()

  const book = useMemo(
    () => supplierBook({ supplier: row.supplier, purchases, payments, incomes }),
    [row, purchases, payments, incomes]
  )

  const target = useMemo(
    () => monthlyTargetFor(targets, row.id, monthKey),
    [targets, row.id, monthKey]
  )

  const boughtThisMonth = useMemo(() => {
    const inMonth = (value: unknown) => String(value || '').slice(0, 7) === monthKey
    const bills = purchases
      .filter(p => String(p.supplier_id || '') === row.id && inMonth(p.date))
      .flatMap(p => p.purchase_items || [])
      .reduce((sum: number, item: any) => sum + roundTaka(item.total_amount), 0)
    // Commission counts toward the target: the supplier credits it into the
    // account and goods can be bought with it.
    const commission = incomes
      .filter(i => String(i.supplier_id || '') === row.id && inMonth(i.date) && isCreditedCommission(i))
      .reduce((sum: number, i: any) => sum + roundTaka(i.amount), 0)
    return roundTaka(bills + commission)
  }, [purchases, incomes, row.id, monthKey])

  const progress = target ? targetLine(target, boughtThisMonth) : null

  const kindLabel: Record<BookEntry['kind'], string> = {
    opening: t('supplier_kOpening'),
    bill: t('supplier_kBill'),
    payment: t('supplier_kPay'),
    commission: t('supplier_kCommission'),
    return: t('supplier_kReturn'),
  }

  /** The book as the supplier would be handed it, balance column and all. */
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

  return (
    <div className="p-4 sm:p-6">
      <button type="button" onClick={onBack} className="btn-secondary mb-4 h-9 !px-3 text-sm">
        <ArrowLeft size={15} /> {t('supplier_backAll')}
      </button>

      <PageHeader
        title={row.name}
        subtitle={row.phone || t('supplier_bookSub')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => onAddTx('payment')} className="btn-primary h-10">
              {t('supplier_giveMoney')}
            </button>
            <button type="button" onClick={() => onAddTx('commission')} className="btn-secondary h-10">
              {t('supplier_addComm')}
            </button>
            <button type="button" onClick={printStatement} className="btn-secondary h-10">
              <Printer size={15} /> {t('supplier_printStmt')}
            </button>
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Kpi
          label={t('supplier_colAvail')}
          value={formatCurr(Math.abs(row.balance))}
          sub={row.balance === 0 ? t('supplier_settled') : row.balance < 0 ? t('supplier_balOwe') : t('supplier_balAdv')}
          tone={row.balance < 0 ? 'red' : row.balance > 0 ? 'green' : undefined}
        />
        <Kpi label={t('supplier_colTotOrder')} value={formatCurr(row.totalOrder)} sub={t('supplier_colSubtotal') + ': ' + formatCurr(row.subtotal)} />
        <div className="card">
          <p className="text-[13px] font-medium text-slate-600">{t('supplier_thisMonthTarget')}</p>
          {progress ? (
            <>
              <p className="mt-1.5 text-[22px] font-bold tabular-nums text-slate-800">{formatCurr(progress.target)}</p>
              <p className="mt-1 text-xs text-slate-500">
                {t('supplier_tLine').replace('{b}', formatCurr(progress.bought)).replace('{t}', formatCurr(progress.target))}
              </p>
              {/* Clamped at the full width: a bar past its own end reads as a
                  rendering fault rather than as good news. */}
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className={progress.met ? 'h-full rounded-full bg-brand-green' : 'h-full rounded-full bg-navy-900'}
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              {progress.commission > 0 && (
                <p className={`mt-2 text-xs font-semibold ${progress.met ? 'text-brand-green' : 'text-slate-600'}`}>
                  {progress.met
                    ? t('supplier_tCommHit').replace('{c}', formatCurr(progress.commission))
                    : t('supplier_tCommMiss')
                      .replace('{r}', formatCurr(progress.remaining))
                      .replace('{c}', formatCurr(progress.commission))}
                </p>
              )}
            </>
          ) : (
            <p className="mt-3 text-sm text-slate-400">{t('supplier_noTargetLong')}</p>
          )}
        </div>
      </div>

      <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
        <div className="border-b border-slate-100 p-4 font-semibold text-slate-800">{t('supplier_bookTitle')}</div>
        <table className="w-full min-w-[860px] text-sm">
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
                <td className="px-4 py-2.5 text-slate-600">{entry.date ? formatDateShort(entry.date) : <NoValue />}</td>
                <td className="px-4 py-2.5">
                  <span className="font-medium text-slate-800">{kindLabel[entry.kind]}</span>
                  {entry.detail && <span className="ml-2 text-slate-500">{entry.detail}</span>}
                  {entry.kind === 'commission' && (
                    <span className="ml-2 text-xs text-slate-400">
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
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                  {entry.plus ? formatCurr(entry.plus) : <ZeroAmount />}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-brand-green">
                  {entry.minus ? formatCurr(entry.minus) : <ZeroAmount />}
                </td>
                <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${balanceTone(entry.after)}`}>
                  {entry.after === 0 ? <ZeroAmount /> : formatCurr(Math.abs(entry.after))}
                </td>
              </tr>
            ))}
            {book.length <= 1 && (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-400">{t('supplier_noBook')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </TableScroller>
    </div>
  )
}
