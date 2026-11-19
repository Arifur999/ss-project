import React, { useEffect, useMemo, useState } from 'react'
import { PrinterIcon as Printer } from '@phosphor-icons/react'
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import TableSkeleton, { BlockSkeleton } from '../../components/TableSkeleton'
import SearchableSelect from '../../components/SearchableSelect'
import { ZeroAmount } from '../../components/CellValue'
import { supabase } from '../../lib/supabase'
import { moneyAxisFormatter, seriesPeak } from '../../lib/chartAxis'
import { printTable } from '../../lib/printTable'
import { monthKeyOf } from '../../lib/supplierTargets'
import { supplierYearReport } from '../../lib/supplierYearReport'
import { useLang } from '../../context/LanguageContext'

// The colour the Yearly report uses for what actually happened, against which
// a grey line reads as the level it is being measured against.
const SERIES_DARK = '#0F1117'
const SERIES_TARGET = '#94A3B8'

/**
 * A year of paying one supplier against the target agreed with them.
 *
 * Every column is about money that moved, not about what was ordered: payment,
 * commission, the two added, how far that got against the month's target, and
 * whether it fell short or went over. The design is explicit that this is what
 * a target means, with a worked example - order five lakh, pay ten, and ten
 * lakh counts - so there is deliberately no "bought" column here.
 *
 * The arithmetic is lib/supplierYearReport, where it is tested. This page
 * fetches, holds the rows, and hands one derived object to the cards, the
 * chart, the twelve rows and the total, so they cannot disagree about a month.
 */
export default function SupplierReport() {
  const { t, formatCurr, monthShort } = useLang()

  const thisYear = new Date().getFullYear()
  const thisMonthNo = Number(monthKeyOf(new Date()).slice(5, 7))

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
      // Not narrowed to the chosen year: changing the year then recomputes and
      // fetches nothing, and a year boundary cannot cut a figure in half.
      const [purchaseRes, paymentRes, supplierRes, incomeRes, targetRes] = await Promise.all([
        supabase.from('purchases').select('date, supplier_id, paid_amount'),
        supabase.from('supplier_payments').select('date, supplier_id, amount'),
        supabase.from('suppliers').select('id, name, company_name').eq('is_active', true).order('company_name'),
        supabase.from('other_incomes').select('date, supplier_id, income_type, amount, account_id, damage_entry_id'),
        supabase.from('purchase_targets').select('*'),
      ])
      if (purchaseRes.error) throw purchaseRes.error
      if (paymentRes.error) throw paymentRes.error
      if (supplierRes.error) throw supplierRes.error

      setPurchases(purchaseRes.data || [])
      setPayments(paymentRes.data || [])
      setSuppliers(supplierRes.data || [])
      // Neither is fatal: without them the sheet still shows what was paid,
      // only the commission and target columns go quiet.
      setIncomes(incomeRes.data || [])
      setTargets(targetRes.data || [])
    } catch (error: any) {
      toast.error(error?.message || 'Could not load the target report')
    } finally {
      setLoading(false)
    }
  }

  const report = useMemo(
    () => supplierYearReport({ year, supplierId: supplierFilter, purchases, payments, incomes, targets }),
    [year, supplierFilter, purchases, payments, incomes, targets]
  )

  const chartRows = useMemo(
    () => report.months.map(row => ({
      name: monthShort(row.month),
      achieved: row.achieved,
      target: row.target,
    })),
    [report, monthShort]
  )

  // Over both series, so the target line and the bars share one scale.
  const peak = useMemo(
    () => seriesPeak(chartRows.flatMap(row => [row.achieved, row.target]), value => value),
    [chartRows]
  )

  const supplierOptions = useMemo(
    () => suppliers.map(row => ({ value: String(row.id), label: row.company_name || row.name || '' })),
    [suppliers]
  )

  const chosen = suppliers.find(row => String(row.id) === supplierFilter)
  const chosenName = chosen ? (chosen.company_name || chosen.name || '') : t('supplier_allSup')
  const subtitle = chosen
    ? t('supplier_rpSubOne').replace('{s}', chosenName).replace('{y}', String(year))
    : t('supplier_rpSubAll').replace('{y}', String(year))
  const tableTitle = t('supplier_tblTitle').replace('{s}', chosenName).replace('{y}', String(year))

  /** "paid extra" / "short" / "on target", which the sign alone will not say. */
  const diffWord = (diff: number, target: number) => {
    if (target <= 0) return ''
    if (diff > 0) return t('supplier_dExtra')
    if (diff < 0) return t('supplier_dShort')
    return t('supplier_dExact')
  }

  function print() {
    printTable({
      title: t('supplier_rpTitle'),
      subtitle: tableTitle,
      columns: [
        { label: t('supplier_colMonth') },
        { label: t('supplier_colTargetAmt'), align: 'right' },
        { label: t('supplier_colPayOnly'), align: 'right' },
        { label: t('supplier_colCommAmt'), align: 'right' },
        { label: t('supplier_colPaidM'), align: 'right' },
        { label: t('supplier_colDiff'), align: 'right' },
        { label: t('supplier_colDoneSoFar'), align: 'right' },
        { label: t('supplier_colYearLeft'), align: 'right' },
      ],
      rows: report.months.map(row => [
        monthShort(row.month),
        formatCurr(row.target),
        formatCurr(row.paid),
        formatCurr(row.commission),
        `${formatCurr(row.achieved)}${row.target > 0 ? ` (${row.percent}%)` : ''}`,
        row.target > 0 ? `${row.diff > 0 ? '+' : ''}${formatCurr(row.diff)}` : '—',
        formatCurr(row.cumulative),
        formatCurr(row.leftForYear),
      ]),
      totalRow: [
        t('supplier_total'),
        formatCurr(report.total.target),
        formatCurr(report.total.paid),
        formatCurr(report.total.commission),
        `${formatCurr(report.total.achieved)}${report.total.target > 0 ? ` (${report.total.percent}%)` : ''}`,
        report.total.target > 0 ? `${report.total.diff > 0 ? '+' : ''}${formatCurr(report.total.diff)}` : '—',
        formatCurr(report.total.cumulative),
        formatCurr(report.total.leftForYear),
      ],
    })
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={t('supplier_rpTitle')}
        subtitle={subtitle}
        actions={
          <button type="button" onClick={print} className="btn-secondary h-10">
            <Printer size={15} /> {t('supplier_printPdf')}
          </button>
        }
      />

      <div className="card mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-56">
            <label className="label">{t('supplier_colSupplier')}</label>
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

      {report.total.target > 0 && (
        <div className="card mb-4 flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[13px] font-medium text-slate-600">{t('supplier_progTitle')}</p>
            <p className={`text-sm font-bold ${report.total.percent >= 100 ? 'text-brand-green' : 'text-slate-700'}`}>
              {report.total.percent}%
            </p>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div
              className={report.total.percent >= 100 ? 'h-full rounded-full bg-brand-green' : 'h-full rounded-full bg-navy-900'}
              style={{ width: `${report.total.percent}%` }}
            />
          </div>
          <p className="text-xs text-slate-500">
            {t('supplier_progLine')
              .replace('{a}', formatCurr(report.total.achieved))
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
                <Bar dataKey="achieved" name={t('supplier_lgAch')} fill={SERIES_DARK} radius={[4, 4, 0, 0]} maxBarSize={22} />
                {/* A line rather than a second bar: the target is the level the
                    bars are measured against, and drawn as a bar it competes
                    with them instead of giving them a scale. */}
                <Line type="monotone" dataKey="target" name={t('supplier_lgTarget')} stroke={SERIES_TARGET} strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
        <div className="border-b border-slate-100 p-4 font-semibold text-slate-800">{tableTitle}</div>
        <table className="w-full min-w-[1060px] text-sm">
          <thead className="table-header">
            <tr>
              <th className="px-4 py-3 text-left">{t('supplier_colMonth')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colTargetAmt')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colPayOnly')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colCommAmt')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colPaidM')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colDiff')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colDoneSoFar')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colYearLeft')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && <TableSkeleton rows={12} cols={8} />}
            {!loading && report.months.map(row => {
              const current = year === thisYear && row.month === thisMonthNo
              return (
                <tr key={row.month} className={`table-row ${current ? 'bg-neutral-50' : ''}`}>
                  <td className="px-4 py-2.5 font-medium text-slate-700">
                    {monthShort(row.month)}
                    {current && (
                      <span className="ml-2 rounded-full bg-navy-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        {t('supplier_curTag')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                    {row.target === 0 ? <ZeroAmount /> : formatCurr(row.target)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">
                    {row.paid === 0 ? <ZeroAmount /> : formatCurr(row.paid)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-brand-blue">
                    {row.commission === 0 ? <ZeroAmount /> : formatCurr(row.commission)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="font-semibold tabular-nums">
                      {row.achieved === 0 ? <ZeroAmount /> : formatCurr(row.achieved)}
                    </div>
                    {row.target > 0 && (
                      <div className={`text-[12.5px] ${row.percent >= 100 ? 'font-semibold text-brand-green' : 'text-slate-500'}`}>
                        {row.percent}%
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {row.target > 0 ? (
                      <>
                        <div className={`font-semibold tabular-nums ${row.diff >= 0 ? 'text-brand-green' : 'text-brand-red'}`}>
                          {row.diff > 0 ? '+' : ''}{formatCurr(row.diff)}
                        </div>
                        <div className="text-[12.5px] text-slate-500">{diffWord(row.diff, row.target)}</div>
                      </>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">
                    {row.cumulative === 0 ? <ZeroAmount /> : formatCurr(row.cumulative)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">
                    {row.leftForYear === 0 ? <ZeroAmount /> : formatCurr(row.leftForYear)}
                  </td>
                </tr>
              )
            })}
          </tbody>
          {!loading && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-neutral-50 font-bold">
                <td className="px-4 py-3">{t('supplier_total')}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCurr(report.total.target)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCurr(report.total.paid)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-brand-blue">{formatCurr(report.total.commission)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCurr(report.total.achieved)}</td>
                <td className={`px-4 py-3 text-right tabular-nums ${report.total.diff >= 0 ? 'text-brand-green' : 'text-brand-red'}`}>
                  {report.total.target > 0 ? `${report.total.diff > 0 ? '+' : ''}${formatCurr(report.total.diff)}` : '—'}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCurr(report.total.cumulative)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCurr(report.total.leftForYear)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </TableScroller>

      {/* Two things the columns cannot say for themselves. */}
      <p className="mt-3 space-y-1 text-xs text-slate-500">
        <span className="block">{t('supplier_diffLegend')}</span>
        <span className="block">{t('supplier_paidNote')}</span>
      </p>
    </div>
  )
}
