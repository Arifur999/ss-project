import React, { useEffect, useMemo, useState } from 'react'
import { ArrowsClockwiseIcon as RefreshCw, PrinterIcon as Printer } from '@phosphor-icons/react'
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import TableSkeleton, { BlockSkeleton } from '../../components/TableSkeleton'
import SearchableSelect from '../../components/SearchableSelect'
import { ZeroAmount } from '../../components/CellValue'
import { CHART_GREEN } from '../../components/ReportCards'
import { supabase } from '../../lib/supabase'
import { moneyAxisFormatter, seriesPeak } from '../../lib/chartAxis'
import { printTable } from '../../lib/printTable'
import { supplierYearReport } from '../../lib/supplierYearReport'
import { useLang } from '../../context/LanguageContext'

// The primary series colour the Yearly report uses for "actual", against which
// CHART_GREEN reads as the money that moved.
const SERIES_DARK = '#0F1117'
const SERIES_TARGET = '#94A3B8'

/**
 * A year of buying against target, month by month.
 *
 * What changed from the version before this: the sheet now has a target column
 * and a closing balance, because targets finally carry what they are worth and
 * the balance is defined in one place for the whole supplier section.
 *
 * The old "Actual Deposit Amount" column is gone and its figure is not: it was
 * order value less incentive, which is Bought minus Commission, two adjacent
 * columns here. What replaced it is "Due at month end", which the old sheet
 * could not show at all.
 *
 * The arithmetic is lib/supplierYearReport, where it is tested. This page
 * fetches, holds the rows, and hands one derived object to the cards, the
 * chart, the twelve rows and the total - so they cannot disagree about a month.
 */
export default function SupplierReport() {
  const { t, formatCurr, monthShort } = useLang()

  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const [supplierFilter, setSupplierFilter] = useState('')
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [purchases, setPurchases] = useState<any[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [incomes, setIncomes] = useState<any[]>([])
  const [targets, setTargets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  // The same eleven-year window the Yearly report offers, so the two Year
  // selects on the site never disagree about which years exist.
  const yearOptions = useMemo(
    () => Array.from({ length: 11 }, (_, index) => thisYear - 5 + index).reverse(),
    [thisYear]
  )

  useEffect(() => { void loadData() }, [])

  async function loadData() {
    try {
      setLoading(true)
      // Deliberately not narrowed to the chosen year. "Due at month end" is a
      // running balance, so everything before January has to be carried in;
      // fetching the year alone would make every figure in that column wrong
      // by the same amount with nothing on the screen to say so. Changing the
      // year then recomputes and fetches nothing.
      const [purchaseRes, paymentRes, supplierRes, incomeRes, targetRes] = await Promise.all([
        supabase.from('purchases').select('date, supplier_id, paid_amount, purchase_items(*)'),
        supabase.from('supplier_payments').select('date, supplier_id, amount'),
        supabase.from('suppliers').select('*').eq('is_active', true).order('company_name'),
        supabase.from('other_incomes').select('date, supplier_id, income_type, amount, account_id, damage_entry_id'),
        supabase.from('purchase_targets').select('*'),
      ])
      if (purchaseRes.error) throw purchaseRes.error
      if (paymentRes.error) throw paymentRes.error
      if (supplierRes.error) throw supplierRes.error

      setPurchases(purchaseRes.data || [])
      setPayments(paymentRes.data || [])
      setSuppliers(supplierRes.data || [])
      // Neither is fatal: without them the sheet still shows what was bought
      // and paid, only the commission and target columns go quiet.
      setIncomes(incomeRes.data || [])
      setTargets(targetRes.data || [])
    } catch (error: any) {
      toast.error(error?.message || 'Could not load the purchase report')
    } finally {
      setLoading(false)
    }
  }

  const report = useMemo(
    () => supplierYearReport({ year, supplierId: supplierFilter, suppliers, purchases, payments, incomes, targets }),
    [year, supplierFilter, suppliers, purchases, payments, incomes, targets]
  )

  const chartRows = useMemo(
    () => report.months.map(row => ({
      name: monthShort(row.month),
      bought: row.bought,
      target: row.target,
      commission: row.commission,
    })),
    [report, monthShort]
  )

  // Over both series, so the target line and the bars are read off one scale.
  const peak = useMemo(
    () => seriesPeak(chartRows.flatMap(row => [row.bought, row.target]), value => value),
    [chartRows]
  )

  const supplierOptions = useMemo(
    () => suppliers.map(row => ({ value: String(row.id), label: row.company_name || row.name || '' })),
    [suppliers]
  )

  const chosen = suppliers.find(row => String(row.id) === supplierFilter)
  const subtitle = chosen
    ? t('supplier_rpSubOne').replace('{s}', chosen.company_name || chosen.name || '').replace('{y}', String(year))
    : t('supplier_rpSubAll').replace('{y}', String(year))

  const monthLabel = (month: number) => monthShort(month)

  function print() {
    printTable({
      title: t('supplier_rpTitle'),
      subtitle,
      columns: [
        { label: t('supplier_colMonth') },
        { label: t('supplier_colTargetAmt'), align: 'right' },
        { label: t('supplier_colBoughtAmt'), align: 'right' },
        { label: t('supplier_colAchieved'), align: 'right' },
        { label: t('supplier_colPaidAmt'), align: 'right' },
        { label: t('supplier_colCommAmt'), align: 'right' },
        { label: t('supplier_colDueEnd'), align: 'right' },
      ],
      rows: report.months.map(row => [
        monthLabel(row.month),
        formatCurr(row.target),
        formatCurr(row.bought),
        row.target > 0 ? `${row.achieved}%` : '—',
        formatCurr(row.paid),
        formatCurr(row.commission),
        formatCurr(row.dueAtEnd),
      ]),
      totalRow: [
        t('supplier_total'),
        formatCurr(report.total.target),
        formatCurr(report.total.bought),
        report.total.target > 0 ? `${report.total.achieved}%` : '—',
        formatCurr(report.total.paid),
        formatCurr(report.total.commission),
        formatCurr(report.total.dueAtEnd),
      ],
    })
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={t('supplier_rpTitle')}
        subtitle={subtitle}
        actions={
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void loadData()} className="btn-secondary h-10" aria-label={t('supplier_refresh')}>
              <RefreshCw size={15} />
            </button>
            <button type="button" onClick={print} className="btn-secondary h-10">
              <Printer size={15} /> {t('supplier_printPdf')}
            </button>
          </div>
        }
      />

      <div className="card mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-56">
            <label className="label">{t('supplier_spTitle')}</label>
            <SearchableSelect
              value={supplierFilter}
              onChange={setSupplierFilter}
              options={supplierOptions}
              placeholder={t('supplier_allSup')}
            />
          </div>
          <div>
            <label className="label">{t('supplier_year')}</label>
            <select className="input h-10 w-auto" value={year} onChange={event => setYear(Number(event.target.value))}>
              {yearOptions.map(option => <option key={option} value={option}>{option}</option>)}
            </select>
          </div>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card label={t('supplier_rBought')} value={formatCurr(report.total.bought)} sub={t('supplier_colTargetAmt') + ': ' + formatCurr(report.total.target)} />
        <Card label={t('supplier_rPaid')} value={formatCurr(report.total.paid)} tone="green" />
        <Card label={t('supplier_rComm')} value={formatCurr(report.total.commission)} tone="blue" />
        <Card
          label={t('supplier_rDue')}
          value={formatCurr(Math.abs(report.total.dueAtEnd))}
          sub={report.total.dueAtEnd < 0 ? t('supplier_balOwe') : report.total.dueAtEnd > 0 ? t('supplier_balAdv') : t('supplier_settled')}
          tone={report.total.dueAtEnd < 0 ? 'red' : report.total.dueAtEnd > 0 ? 'green' : undefined}
        />
      </div>

      {report.total.target > 0 && (
        <div className="card mb-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[13px] font-medium text-slate-600">{t('supplier_progTitle')}</p>
            <p className={`text-sm font-bold ${report.total.achieved >= 100 ? 'text-brand-green' : 'text-slate-700'}`}>
              {report.total.achieved}%
            </p>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className={report.total.achieved >= 100 ? 'h-full rounded-full bg-brand-green' : 'h-full rounded-full bg-navy-900'}
              style={{ width: `${report.total.achieved}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {t('supplier_progLine')
              .replace('{a}', formatCurr(report.total.bought))
              .replace('{t}', formatCurr(report.total.target))}
          </p>
        </div>
      )}

      <div className="card mb-4">
        <p className="mb-3 font-semibold text-slate-800">{t('supplier_chartTitle')}</p>
        {loading ? (
          <BlockSkeleton height="h-72" />
        ) : (
          <div style={{ height: 288 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartRows} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 12, fill: '#64748B' }}
                  axisLine={false} tickLine={false}
                  tickFormatter={moneyAxisFormatter(peak)}
                />
                <Tooltip formatter={(value: any) => formatCurr(Number(value))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="bought" name={t('supplier_lgBought')} fill={SERIES_DARK} radius={[4, 4, 0, 0]} maxBarSize={22} />
                <Bar dataKey="commission" name={t('supplier_lgComm')} fill={CHART_GREEN} radius={[4, 4, 0, 0]} maxBarSize={22} />
                {/* A line rather than a third bar: the target is the level the
                    bars are measured against, and drawn as a bar it competes
                    with them instead of giving them a scale. */}
                <Line type="monotone" dataKey="target" name={t('supplier_lgTarget')} stroke={SERIES_TARGET} strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
        <div className="border-b border-slate-100 p-4 font-semibold text-slate-800">{subtitle}</div>
        <table className="w-full min-w-[920px] text-sm">
          <thead className="table-header">
            <tr>
              <th className="px-4 py-3 text-left">{t('supplier_colMonth')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colTargetAmt')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colBoughtAmt')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colAchieved')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colPaidAmt')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colCommAmt')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colDueEnd')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && <TableSkeleton rows={12} cols={7} />}
            {!loading && report.months.map(row => (
              <tr key={row.month} className={`table-row ${row.month === new Date().getMonth() + 1 && year === thisYear ? 'bg-neutral-50' : ''}`}>
                <td className="px-4 py-2.5 font-medium text-slate-700">{monthLabel(row.month)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                  {row.target === 0 ? <ZeroAmount /> : formatCurr(row.target)}
                </td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                  {row.bought === 0 ? <ZeroAmount /> : formatCurr(row.bought)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {row.target > 0 ? (
                    <span className={row.achieved >= 100 ? 'font-semibold text-brand-green' : 'text-slate-600'}>
                      {row.achieved}%
                    </span>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-brand-green">
                  {row.paid === 0 ? <ZeroAmount /> : formatCurr(row.paid)}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-brand-blue">
                  {row.commission === 0 ? <ZeroAmount /> : formatCurr(row.commission)}
                </td>
                <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${row.dueAtEnd < 0 ? 'text-brand-red' : row.dueAtEnd > 0 ? 'text-brand-green' : 'text-slate-500'}`}>
                  {row.dueAtEnd === 0 ? <ZeroAmount /> : formatCurr(Math.abs(row.dueAtEnd))}
                </td>
              </tr>
            ))}
          </tbody>
          {!loading && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-neutral-50 font-bold">
                <td className="px-4 py-3">{t('supplier_total')}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCurr(report.total.target)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCurr(report.total.bought)}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {report.total.target > 0 ? `${report.total.achieved}%` : '—'}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-brand-green">{formatCurr(report.total.paid)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-brand-blue">{formatCurr(report.total.commission)}</td>
                <td className={`px-4 py-3 text-right tabular-nums ${report.total.dueAtEnd < 0 ? 'text-brand-red' : 'text-brand-green'}`}>
                  {formatCurr(Math.abs(report.total.dueAtEnd))}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </TableScroller>

      {/* Two things the columns cannot say for themselves: the total of a
          running balance is December's figure rather than a sum, and the old
          Actual Deposit column is Bought minus Commission. */}
      <p className="mt-3 text-xs text-slate-500">{t('supplier_rpFoot')}</p>
    </div>
  )
}

function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'red' | 'green' | 'blue' }) {
  const colour = tone === 'red' ? 'text-brand-red' : tone === 'green' ? 'text-brand-green' : tone === 'blue' ? 'text-brand-blue' : 'text-slate-800'
  return (
    <div className="card">
      <p className="text-[13px] font-medium text-slate-600">{label}</p>
      <p className={`mt-1.5 text-[22px] font-bold tabular-nums ${colour}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  )
}
