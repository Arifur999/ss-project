import React, { useEffect, useMemo, useState } from 'react'
import {
  CaretRightIcon as CaretRight, MagnifyingGlassIcon as Search, PackageIcon as Package,
  PrinterIcon as Printer, TruckIcon as Truck,
} from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import TableSkeleton from '../../components/TableSkeleton'
import ReceiveMemoModal from '../../components/ReceiveMemoModal'
import PrintPreviewModal, { type PrintPreviewData } from '../../components/PrintPreviewModal'
import { supabase } from '../../lib/supabase'
import { useLang } from '../../context/LanguageContext'
import { inPeriod, type Period } from '../../lib/periodFilter'
import PeriodFilter from '../../components/PeriodFilter'
import {
  filterPending, groupBySupplier, pendingLines, pendingSuppliers, pendingTotals,
  type PendingLine,
} from '../../lib/pendingProducts'

/**
 * What is still to come in, company by company.
 *
 * Product Received answers "tick this line off"; this page answers the
 * question a shop actually opens its books with - who owes me goods, how long
 * have they had my money, and what is it worth. So it groups by supplier
 * rather than listing lines, puts the company owing most at the top, and says
 * in red when something has been waiting more than a fortnight.
 *
 * Receiving happens here too, as one memo for a whole lorry, because that is
 * how the goods arrive: one delivery, one supplier, several orders.
 *
 * The arithmetic is in lib/pendingProducts, under test. This file is the
 * screen only.
 */
export default function PendingProducts() {
  const { t, formatCurr, formatDateShort } = useLang()

  const [purchases, setPurchases] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const [query, setQuery] = useState('')
  const [supplier, setSupplier] = useState('')
  const [status, setStatus] = useState<'all' | 'pending' | 'partial'>('all')
  const [period, setPeriod] = useState<Period>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [touchedGroups, setTouchedGroups] = useState(false)
  const [receiving, setReceiving] = useState<PendingLine[] | null>(null)
  const [preview, setPreview] = useState<PrintPreviewData | null>(null)

  useEffect(() => { void load() }, [])

  async function load() {
    try {
      setLoading(true)
      const { data, error } = await supabase
        .from('purchases')
        .select('id, si_no, date, supplier_id, supplier_name, shipping_status, purchase_items(*)')
      if (error) throw error
      setPurchases(data || [])
    } catch (error: any) {
      toast.error(error?.message || 'Could not load pending products')
    } finally {
      setLoading(false)
    }
  }

  const allLines = useMemo(() => pendingLines(purchases), [purchases])

  const visible = useMemo(
    () => filterPending(
      allLines.filter(line => inPeriod(line.date, period, from, to)),
      { query, supplier, status },
    ),
    [allLines, period, from, to, query, supplier, status],
  )

  const groups = useMemo(() => groupBySupplier(visible), [visible])
  const totals = useMemo(() => pendingTotals(visible), [visible])
  const suppliers = useMemo(() => pendingSuppliers(allLines), [allLines])

  /**
   * The worst company is open to begin with, and stays open on its own terms
   * after that. Opening every group would bury the one that matters; opening
   * none would make the page look empty when it is not.
   */
  const isOpen = (name: string) => (touchedGroups ? !!open[name] : name === groups[0]?.supplier)

  function toggle(name: string) {
    const next = { ...open }
    if (!touchedGroups) {
      // First click: keep whatever was showing, then flip this one.
      if (groups[0]) next[groups[0].supplier] = true
      setTouchedGroups(true)
    }
    next[name] = !isOpen(name)
    setOpen(next)
  }

  function setAll(value: boolean) {
    const next: Record<string, boolean> = {}
    for (const group of groups) next[group.supplier] = value
    setTouchedGroups(true)
    setOpen(next)
  }

  /**
   * The sheet, as it will print.
   *
   * Built here and shown first, because what this page prints is a filtered
   * view and the mistake it invites is printing the wrong slice.
   */
  function buildPreview(): PrintPreviewData {
    const tabLabel = status === 'all' ? '' : status === 'partial' ? t('pending_tabPartial') : t('pending_tabPending')
    return {
      title: t('pending_title'),
      filter: [supplier || t('pending_allSuppliers'), tabLabel, query ? `"${query}"` : ''].filter(Boolean).join(' · '),
      columns: [
        { label: '#' },
        { label: t('purchase_colSupplier') },
        { label: t('pending_colPo') },
        { label: t('common_date') },
        { label: t('purchase_colProduct') },
        { label: t('pending_colOrdered'), align: 'right' },
        { label: t('common_received'), align: 'right' },
        { label: t('pending_colPending'), align: 'right' },
        { label: t('common_status') },
        { label: t('pending_colWaiting'), align: 'right' },
      ],
      rows: groups.flatMap(group => group.lines).map((line, index) => [
        index + 1,
        line.supplier,
        line.siNo,
        formatDateShort(line.date),
        line.name,
        line.ordered,
        line.received,
        line.pending,
        line.status === 'partial' ? t('pending_stPartial') : t('pending_stPending'),
        t('pending_days').replace('{n}', String(line.ageDays)),
      ]),
      totalRow: [
        `${t('pending_qtyTotal')}: ${totals.qty}`, '', '', '', '', '', '',
        String(totals.qty), '', formatCurr(totals.value),
      ],
      foot: `${t('pending_qtyTotal')}: ${totals.qty} · ${t('pending_valueTotal')}: ${formatCurr(totals.value)}`,
    }
  }

  const tabs: Array<{ key: 'all' | 'pending' | 'partial'; label: string }> = [
    { key: 'all', label: t('pending_tabAll') },
    { key: 'pending', label: t('pending_tabPending') },
    { key: 'partial', label: t('pending_tabPartial') },
  ]

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title={t('pending_title')} subtitle={t('pending_subtitle')} />

      <div className="card mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              className="input h-10 pl-9"
              placeholder={t('pending_search')}
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </div>

          <select
            className="input h-10 w-auto"
            value={supplier}
            onChange={event => setSupplier(event.target.value)}
          >
            <option value="">{t('pending_allSuppliers')}</option>
            {suppliers.map(name => <option key={name} value={name}>{name}</option>)}
          </select>

          <PeriodFilter period={period} setPeriod={setPeriod} from={from} setFrom={setFrom} to={to} setTo={setTo} />

          <div className="flex items-center gap-1 rounded-xl bg-neutral-100 p-1" role="tablist">
            {tabs.map(tab => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={status === tab.key}
                onClick={() => setStatus(tab.key)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  status === tab.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="ml-auto flex items-center gap-3">
            <span className="whitespace-nowrap text-sm text-slate-600">
              {t('pending_valueTotal')}: <b className="tabular-nums text-slate-900">{formatCurr(totals.value)}</b>
            </span>
            <button type="button" className="btn-secondary h-10" onClick={() => setPreview(buildPreview())}>
              <Printer size={16} /> {t('supplier_print')}
            </button>
            <button type="button" className="btn-primary h-10" onClick={() => setReceiving([])}>
              <Truck size={16} /> {t('pending_receiveBtn')}
            </button>
          </div>
        </div>

        {groups.length > 1 && (
          <div className="mt-3 flex gap-3 text-xs font-medium text-slate-500">
            <button type="button" className="hover:text-slate-800" onClick={() => setAll(true)}>{t('pending_expandAll')}</button>
            <span>·</span>
            <button type="button" className="hover:text-slate-800" onClick={() => setAll(false)}>{t('pending_collapseAll')}</button>
          </div>
        )}
      </div>

      {loading && (
        <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
          <table className="w-full text-sm"><tbody><TableSkeleton rows={6} cols={6} /></tbody></table>
        </TableScroller>
      )}

      {!loading && groups.length === 0 && (
        <div className="card py-14 text-center">
          <Package size={32} className="mx-auto text-slate-300" />
          <p className="mt-3 font-semibold text-slate-700">{t('pending_empty')}</p>
        </div>
      )}

      {!loading && groups.map(group => {
        const expanded = isOpen(group.supplier)
        return (
          <section key={group.supplier} className="card mb-3 p-0">
            <button
              type="button"
              onClick={() => toggle(group.supplier)}
              aria-expanded={expanded}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
            >
              <CaretRight
                size={16}
                className="shrink-0 text-slate-400 transition-transform"
                style={{ transform: expanded ? 'rotate(90deg)' : undefined }}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-slate-800">{group.supplier}</span>
                <span className="block text-xs text-slate-500">
                  {t('pending_groupSub').replace('{o}', String(group.orders)).replace('{p}', String(group.products))}
                </span>
              </span>
              {group.lateCount > 0 && (
                <span className="shrink-0 rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-brand-red">
                  {t('pending_lateN').replace('{n}', String(group.lateCount))}
                </span>
              )}
              <span className="shrink-0 text-right">
                <span className="block font-bold tabular-nums text-slate-900">{formatCurr(group.value)}</span>
                <span className="block text-xs text-slate-500">{t('pending_amount')}: {group.qty}</span>
              </span>
            </button>

            {expanded && (
              <TableScroller className="overflow-x-auto border-t border-slate-100">
                <table className="w-full min-w-[1040px] text-sm">
                  <thead className="table-header">
                    <tr>
                      <th className="px-4 py-3 text-left">{t('pending_colPo')}</th>
                      <th className="px-4 py-3 text-left">{t('common_date')}</th>
                      <th className="px-4 py-3 text-left">{t('purchase_colProduct')}</th>
                      <th className="px-4 py-3 text-right">{t('pending_colOrdered')}</th>
                      <th className="px-4 py-3 text-right">{t('common_received')}</th>
                      <th className="px-4 py-3 text-right">{t('pending_colPending')}</th>
                      <th className="px-4 py-3 text-right">{t('pending_colValue')}</th>
                      <th className="px-4 py-3 text-left">{t('common_status')}</th>
                      <th className="px-4 py-3 text-left">{t('pending_colWaiting')}</th>
                      <th className="px-4 py-3 text-right">{t('common_actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.lines.map(line => (
                      <tr key={line.id} className={`table-row ${line.late ? 'bg-red-50/40' : ''}`}>
                        <td className="px-4 py-2.5">
                          {/* The order behind the line, one click away: the
                              question after "who owes me this" is usually
                              "what did I order, exactly". */}
                          <Link
                            to={`/purchase/ledger?po=${encodeURIComponent(line.siNo)}`}
                            className="font-medium text-brand-blue hover:underline"
                          >
                            {line.siNo}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">{formatDateShort(line.date)}</td>
                        <td className="px-4 py-2.5">
                          <div className="max-w-[260px] break-words font-medium text-slate-800">{line.name}</div>
                          <div className="text-xs text-slate-400">{line.code}</div>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{line.ordered}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{line.received}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">{line.pending}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{formatCurr(line.value)}</td>
                        <td className="px-4 py-2.5">
                          <span className={line.status === 'partial' ? 'badge-blue' : 'badge-orange'}>
                            {line.status === 'partial' ? t('pending_stPartial') : t('pending_stPending')}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <span className={line.late ? 'badge-red' : 'badge-slate'}>
                            {t('pending_days').replace('{n}', String(line.ageDays))}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            className="btn-secondary !px-3 !py-1.5 text-xs"
                            onClick={() => setReceiving([line])}
                          >
                            {t('pending_receive')}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScroller>
            )}
          </section>
        )
      })}

      <PrintPreviewModal data={preview} onClose={() => setPreview(null)} />

      <ReceiveMemoModal
        isOpen={receiving !== null}
        startWith={receiving || []}
        lines={allLines}
        onClose={() => setReceiving(null)}
        onSaved={() => { setReceiving(null); void load() }}
      />
    </div>
  )
}
