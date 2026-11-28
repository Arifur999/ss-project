import React, { useEffect, useMemo, useState } from 'react'
import {
  EyeIcon as Eye, MagnifyingGlassIcon as Search, PrinterIcon as Printer, TrashIcon as Trash, XIcon as X,
} from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import TableSkeleton from '../../components/TableSkeleton'
import PeriodFilter from '../../components/PeriodFilter'
import { confirmAction } from '../../components/ConfirmDialog'
import PrintPreviewModal, { type PrintPreviewData } from '../../components/PrintPreviewModal'
import { NoValue } from '../../components/CellValue'
import { useLang } from '../../context/LanguageContext'
import { openPrintDialog } from '../../lib/printTable'
import { inPeriod, type Period } from '../../lib/periodFilter'
import { readRememberedBusinessContact, readRememberedBusinessName } from '../../lib/businessBrand'
import {
  filterMemos, memoRows, memoSuppliers, memoTotals, productRows, productTotals, waitBreakdown, type MemoRow,
} from '../../lib/receiveLedger'
import { deleteReceiveMemo, getReceiveMemos } from '../../services/purchase.services'

/**
 * The book of deliveries.
 *
 * Two readings of the same rows, because two questions get asked of them:
 * what came in on Tuesday (memo by memo), and when did these chairs arrive
 * (product by product). Both are built in lib/receiveLedger, under test.
 *
 * Deleting a memo is not a tidy-up: it takes the goods back out of stock and
 * puts them back on the purchase order as pending. The dialog says so, and
 * the server refuses outright if any of them have already been sold.
 */
export default function ReceiveLedger() {
  const { t, formatCurr, formatDateShort } = useLang()

  const [memos, setMemos] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'memos' | 'items'>('memos')
  const [query, setQuery] = useState('')
  const [supplier, setSupplier] = useState('')
  const [period, setPeriod] = useState<Period>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [viewing, setViewing] = useState<MemoRow | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [preview, setPreview] = useState<PrintPreviewData | null>(null)

  useEffect(() => { void load() }, [])

  async function load() {
    try {
      setLoading(true)
      setMemos(await getReceiveMemos() || [])
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'Could not load the receive ledger')
    } finally {
      setLoading(false)
    }
  }

  const allRows = useMemo(() => memoRows(memos), [memos])
  const rows = useMemo(
    () => filterMemos(allRows.filter(row => inPeriod(row.date, period, from, to)), { query, supplier }),
    [allRows, period, from, to, query, supplier],
  )
  const products = useMemo(() => productRows(rows, query), [rows, query])
  const suppliers = useMemo(() => memoSuppliers(allRows), [allRows])

  /**
   * How long the supplier took, in words. Blank when the order carries no
   * date to count from, rather than a confident "0 days".
   */
  function waitLabel(days: number | null): string {
    const wait = waitBreakdown(days)
    if (!wait) return ''
    if (wait.months === 0) return t('rlg_durDays').replace('{d}', String(wait.days))
    return t('rlg_durMonths').replace('{m}', String(wait.months)).replace('{d}', String(wait.days))
  }

  const totals = memoTotals(rows)
  const itemTotals = productTotals(products)
  const hasFilter = !!(query || supplier || period !== 'all')

  async function remove(row: MemoRow) {
    const ok = await confirmAction({
      title: t('rlg_delTitle').replace('{m}', row.memoNo),
      message: t('rlg_delBody'),
      confirmText: t('common_delete'),
    })
    if (!ok) return

    setBusyId(row.id)
    try {
      await deleteReceiveMemo(row.id)
      toast.success(t('rlg_deleted').replace('{m}', row.memoNo))
      await load()
    } catch (error: any) {
      toast.error(error?.response?.data?.message || error?.message || 'Could not delete this memo')
    } finally {
      setBusyId(null)
    }
  }

  /** The sheet, as it will print - shown first, so the wrong slice is not. */
  function buildPreview(): PrintPreviewData {
    const filterLine = [supplier || t('pending_allSuppliers'), query ? `"${query}"` : ''].filter(Boolean).join(' · ')

    if (view === 'items') {
      return {
        title: `${t('rlg_title')} · ${t('rlg_tabItems')}`,
        filter: filterLine,
        columns: [
          { label: t('rlg_colMemo') }, { label: t('common_date') }, { label: t('purchase_colSupplier') },
          { label: t('rlg_colCode') }, { label: t('purchase_colProduct') },
          { label: t('purchase_colQty'), align: 'right' }, { label: t('rlg_colValue'), align: 'right' },
          { label: t('rlg_colReceiver') }, { label: t('rlg_colDuration') },
        ],
        rows: products.map(row => [
          row.memoNo, formatDateShort(row.date), row.supplier, row.code, row.name,
          row.qty, formatCurr(row.value), row.receiver, waitLabel(row.waitedDays) || '-',
        ]),
        totalRow: [
          `${t('rlg_products')}: ${itemTotals.products}`, '', '', '', '',
          String(itemTotals.qty), formatCurr(itemTotals.amount), '', '',
        ],
        foot: `${t('rlg_products')}: ${itemTotals.products} · ${t('purchase_colQty')}: ${itemTotals.qty}`,
      }
    }

    return {
      title: t('rlg_title'),
      filter: filterLine,
      columns: [
        { label: '#' }, { label: t('common_date') }, { label: t('pending_colPo') },
        { label: t('purchase_colSupplier') }, { label: t('rlg_colVehicle') },
        { label: t('rlg_colItems'), align: 'right' }, { label: t('purchase_colQty'), align: 'right' },
        { label: t('rlg_colAmount'), align: 'right' }, { label: t('rlg_colReceiver') },
      ],
      rows: rows.map((row, index) => [
        index + 1, formatDateShort(row.date), row.siNos.join(', '), row.supplier,
        row.vehicle || '-', row.items, row.qty, formatCurr(row.amount), row.receiver,
      ]),
      totalRow: [
        `${t('rlg_memos')}: ${totals.memos}`, '', '', '', '', '',
        String(totals.qty), formatCurr(totals.amount), '',
      ],
      foot: `${t('rlg_memos')}: ${totals.memos} · ${t('purchase_colQty')}: ${totals.qty} · ${t('rlg_colAmount')}: ${formatCurr(totals.amount)}`,
    }
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title={t('rlg_title')} subtitle={t('rlg_subtitle')} />

      <div className="card mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              className="input h-10 pl-9"
              placeholder={t('rlg_search')}
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </div>

          <select className="input h-10 w-auto" value={supplier} onChange={event => setSupplier(event.target.value)}>
            <option value="">{t('pending_allSuppliers')}</option>
            {suppliers.map(name => <option key={name} value={name}>{name}</option>)}
          </select>

          <PeriodFilter period={period} setPeriod={setPeriod} from={from} setFrom={setFrom} to={to} setTo={setTo} />

          {hasFilter && (
            <button
              type="button"
              className="btn-secondary h-10"
              onClick={() => { setQuery(''); setSupplier(''); setPeriod('all'); setFrom(''); setTo('') }}
            >
              <X size={15} /> {t('rlg_clearFilters')}
            </button>
          )}

          <div className="flex items-center gap-1 rounded-xl bg-neutral-100 p-1" role="tablist">
            {([['memos', t('rlg_tabMemos')], ['items', t('rlg_tabItems')]] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => setView(key)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  view === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="ml-auto flex items-center gap-3 text-sm text-slate-600">
            {view === 'memos' ? (
              <>
                <span>{t('rlg_memos')}: <b className="tabular-nums text-slate-900">{totals.memos}</b></span>
                <span>{t('purchase_colQty')}: <b className="tabular-nums text-slate-900">{totals.qty}</b></span>
              </>
            ) : (
              <>
                <span>{t('rlg_products')}: <b className="tabular-nums text-slate-900">{itemTotals.products}</b></span>
                <span>{t('purchase_colQty')}: <b className="tabular-nums text-slate-900">{itemTotals.qty}</b></span>
              </>
            )}
            <button type="button" className="btn-primary h-10" onClick={() => setPreview(buildPreview())}>
              <Printer size={16} /> {t('supplier_print')}
            </button>
          </div>
        </div>
      </div>

      <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
        {view === 'memos' ? (
          <table className="w-full min-w-[1080px] text-sm">
            <thead className="table-header">
              <tr>
                <th className="px-4 py-3 text-left">#</th>
                <th className="px-4 py-3 text-left">{t('common_date')}</th>
                <th className="px-4 py-3 text-left">{t('rlg_colMemo')}</th>
                <th className="px-4 py-3 text-left">{t('pending_colPo')}</th>
                <th className="px-4 py-3 text-left">{t('purchase_colSupplier')}</th>
                <th className="px-4 py-3 text-left">{t('rlg_colVehicle')}</th>
                <th className="px-4 py-3 text-right">{t('rlg_colItems')}</th>
                <th className="px-4 py-3 text-right">{t('purchase_colQty')}</th>
                <th className="px-4 py-3 text-right">{t('rlg_colAmount')}</th>
                <th className="px-4 py-3 text-left">{t('rlg_colReceiver')}</th>
                <th className="px-4 py-3 text-right">{t('common_actions')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && <TableSkeleton rows={5} cols={11} />}
              {!loading && rows.map((row, index) => (
                <tr key={row.id} className="table-row">
                  <td className="px-4 py-2.5 text-slate-500">{index + 1}</td>
                  <td className="px-4 py-2.5 text-slate-600">{formatDateShort(row.date)}</td>
                  <td className="px-4 py-2.5 font-semibold text-slate-800">{row.memoNo}</td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {row.siNos.length === 0 ? <NoValue /> : row.siNos.map((si, i) => (
                      <React.Fragment key={si}>
                        {i > 0 && ', '}
                        <Link to={`/purchase/ledger?po=${encodeURIComponent(si)}`} className="text-brand-blue hover:underline">
                          {si}
                        </Link>
                      </React.Fragment>
                    ))}
                  </td>
                  <td className="px-4 py-2.5">
                    {/* Clicking a company narrows the book to it - the usual
                        next question after spotting one delivery from them. */}
                    <button
                      type="button"
                      className="text-left text-slate-700 hover:text-brand-blue hover:underline"
                      onClick={() => setSupplier(row.supplier)}
                    >
                      {row.supplier}
                    </button>
                  </td>
                  <td className="max-w-[180px] break-words px-4 py-2.5 text-slate-600">{row.vehicle || <NoValue />}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-600">{row.items}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-700">{row.qty}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">{formatCurr(row.amount)}</td>
                  <td className="px-4 py-2.5 text-slate-600">{row.receiver || <NoValue />}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1">
                      <IconButton label={t('rlg_view')} onClick={() => setViewing(row)}><Eye size={16} /></IconButton>
                      <IconButton label={t('rlg_print')} onClick={() => printMemo(row)}><Printer size={16} /></IconButton>
                      <IconButton label={t('rlg_delete')} danger disabled={busyId === row.id} onClick={() => void remove(row)}>
                        <Trash size={16} />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && rows.length === 0 && (
                <tr><td colSpan={11} className="py-10 text-center text-slate-400">{t('rlg_noMemos')}</td></tr>
              )}
            </tbody>
          </table>
        ) : (
          <table className="w-full min-w-[980px] text-sm">
            <thead className="table-header">
              <tr>
                <th className="px-4 py-3 text-left">{t('rlg_colMemo')}</th>
                <th className="px-4 py-3 text-left">{t('common_date')}</th>
                <th className="px-4 py-3 text-left">{t('purchase_colSupplier')}</th>
                <th className="px-4 py-3 text-left">{t('rlg_colCode')}</th>
                <th className="px-4 py-3 text-left">{t('purchase_colProduct')}</th>
                <th className="px-4 py-3 text-right">{t('purchase_colQty')}</th>
                <th className="px-4 py-3 text-right">{t('rlg_colValue')}</th>
                <th className="px-4 py-3 text-left">{t('rlg_colReceiver')}</th>
                <th className="whitespace-nowrap px-4 py-3 text-left">{t('rlg_colDuration')}</th>
                <th className="px-4 py-3 text-right">{t('common_actions')}</th>
              </tr>
            </thead>
            <tbody>
              {loading && <TableSkeleton rows={5} cols={10} />}
              {!loading && products.map(row => (
                <tr key={row.id} className="table-row align-top">
                  <td className="whitespace-nowrap px-4 py-2.5 font-medium text-slate-700">{row.memoNo}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatDateShort(row.date)}</td>
                  <td className="px-4 py-2.5 text-slate-700">{row.supplier}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{row.code}</td>
                  {/* Names run to "Wooden Dining-HTDH-321-2-Marble Top(Crema
                      Nuova Premium-Turkey)(8 Seater)". Bounded and wrapped, so
                      one long name cannot stretch the table and push the money
                      off the right-hand edge. */}
                  <td className="max-w-[260px] break-words px-4 py-2.5 font-medium text-slate-800">{row.name}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-700">{row.qty}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-700">{formatCurr(row.value)}</td>
                  <td className="px-4 py-2.5 text-slate-600">{row.receiver || <NoValue />}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                    {row.waitedDays === null ? <NoValue /> : waitLabel(row.waitedDays)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <IconButton
                      label={t('rlg_view')}
                      onClick={() => setViewing(rows.find(memo => memo.id === row.memoId) || null)}
                    >
                      <Eye size={16} />
                    </IconButton>
                  </td>
                </tr>
              ))}
              {!loading && products.length === 0 && (
                <tr><td colSpan={10} className="py-10 text-center text-slate-400">{t("rlg_noProducts")}</td></tr>
              )}
            </tbody>
          </table>
        )}
      </TableScroller>

      <PrintPreviewModal data={preview} onClose={() => setPreview(null)} />

      {viewing && <MemoSheet row={viewing} onClose={() => setViewing(null)} />}
    </div>
  )

  function printMemo(row: MemoRow) {
    const win = window.open('', '_blank', 'width=900,height=760')
    if (!win) {
      toast.error('Please allow popups to print')
      return
    }
    win.document.write(memoSheetHtml(row))
    win.document.close()
    // Asked from here rather than from a <script> inside that window: the
    // production CSP is script-src 'self', which a window.open('') document
    // inherits, so an embedded script never runs. See openPrintDialog.
    openPrintDialog(win)
  }

  /** The memo as a sheet of paper: the thing both sides sign. */
  function memoSheetHtml(row: MemoRow): string {
    const esc = (value: unknown) => String(value ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;')

    const business = readRememberedBusinessName()
    const contact = readRememberedBusinessContact()
    const contactLine = [contact.address, contact.phone].filter(Boolean).join(" · ")
    const field = (label: string, value: string) =>
      `<div><strong>${esc(label)}:</strong> ${esc(value || '-')}</div>`

    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(row.memoNo)}</title>
<style>
  body { font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; color: #111; margin: 24px; }
  h1 { font-size: 18px; margin: 0; }
  .head { text-align: center; margin-bottom: 18px; }
  .sub { font-size: 12px; color: #555; }
  .title { margin-top: 10px; font-weight: 700; letter-spacing: 1px; }
  .band { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px 18px; font-size: 12px; padding: 8px 0; border-bottom: 1px solid #d1d5db; }
  .band.wide { grid-template-columns: 1fr; }
  .band.last { border-bottom: none; margin-bottom: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; }
  th { background: #f3f4f6; }
  td.n, th.n { text-align: right; }
  .total td { font-weight: 700; background: #fafafa; }
  .sign { display: flex; justify-content: space-between; margin-top: 54px; font-size: 12px; }
  .sign div { border-top: 1px solid #999; padding-top: 6px; width: 200px; text-align: center; }
  .note { margin-top: 28px; border: 1px solid #c7ccd3; border-radius: 4px; padding: 8px 10px; min-height: 64px; font-size: 12px; }
  .note-label { font-weight: 700; margin-bottom: 4px; }
  .note-body { white-space: pre-wrap; }
</style></head><body>
<div class="head">
  <h1>${esc(business)}</h1>
  <div class="sub">${esc(contactLine)}</div>
  <div class="title">${esc(t('rlg_memoHead'))}</div>
</div>
<!-- Three bands, in the order the owner set them.
     The orders first and alone: one lorry settles several, and the list was
     wrapping into the fields beside it and pushing the whole block crooked.
     Then the memo itself, then the lorry and its driver. -->
<div class="band wide">
  ${field(t('rlg_poNo'), row.siNos.join(', '))}
</div>
<div class="band">
  ${field(t('rlg_memoNo'), row.memoNo)}
  ${field(t('rcv_date'), formatDateShort(row.date))}
  ${field(t('rcv_receiver'), row.receiver)}
</div>
<div class="band last">
  ${field(t('rcv_vehicle'), row.vehicle)}
  ${field(t('rcv_driverName'), row.driverName)}
  ${field(t('rcv_driverPhone'), row.driverPhone)}
</div>
<table>
  <thead><tr>
    <th>#</th><th>${esc(t('rlg_colCode'))}</th><th>${esc(t('purchase_colProduct'))}</th>
    <th>${esc(t('pending_colPo'))}</th><th class="n">${esc(t('pending_colOrdered'))}</th>
    <th class="n">${esc(t('rcv_now'))}</th><th class="n">${esc(t('rcv_after'))}</th>
    <th class="n">${esc(t('rlg_colValue'))}</th>
  </tr></thead>
  <tbody>
    ${row.lines.map((line, index) => `<tr>
      <td>${index + 1}</td><td>${esc(line.code)}</td><td>${esc(line.name)}</td>
      <td>${esc(line.siNo)}</td><td class="n">${line.ordered}</td>
      <td class="n">${line.qty}</td>
      <td class="n">${line.pendingAfter === null ? '-' : line.pendingAfter}</td>
      <td class="n">${esc(formatCurr(line.value))}</td>
    </tr>`).join('')}
    <tr class="total">
      <td colspan="5">${esc(t('common_total'))}</td>
      <td class="n">${row.qty}</td>
      <td></td>
      <td class="n">${esc(formatCurr(row.amount))}</td>
    </tr>
  </tbody>
</table>
<div class="sign"><div>${esc(t('rlg_signReceiver'))}</div><div>${esc(t('rlg_signSupplier'))}</div></div>
<!-- Under the signatures, where the owner wants it, and drawn whether or not
     there is anything in it: a memo is signed at the gate and argued over
     later, so an empty box here is a place to write by hand on the copy the
     driver is holding. -->
<div class="note">
  <div class="note-label">${esc(t('common_note'))}</div>
  <div class="note-body">${esc(row.notes)}</div>
</div>
</body></html>`
  }

  function MemoSheet({ row, onClose }: { row: MemoRow; onClose: () => void }) {
    return (
      // A real delivery runs to twenty lines or more with product names like
      // "Fixed Visitor Chair-HCFVM-201-B-6-3". At max-w-3xl those eight
      // columns could not fit, so the table scrolled sideways with the money
      // column off the edge, and the whole dialog grew down the page instead
      // of scrolling inside itself. Wide enough for the columns, and the sheet
      // scrolls within a bounded height.
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-black/50" onClick={onClose} />
        <div className="relative flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl bg-white shadow-2xl">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
            <h3 className="text-lg font-semibold text-slate-800">{t('rlg_memoTitle')}</h3>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-secondary h-9" onClick={() => printMemo(row)}>
                <Printer size={15} /> {t('supplier_print')}
              </button>
              <button type="button" aria-label={t('common_close')} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100" onClick={onClose}>
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {/* The same three bands the paper prints, in the same order.
                This is the preview of that paper; if the two were laid out
                differently, the preview would stop being one. */}
            <div className="border-b border-slate-200 pb-2 text-sm">
              <Field label={t('rlg_poNo')} value={row.siNos.join(', ')} />
            </div>
            <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 border-b border-slate-200 py-2 text-sm sm:grid-cols-3">
              <Field label={t('rlg_memoNo')} value={row.memoNo} />
              <Field label={t('rcv_date')} value={formatDateShort(row.date)} />
              <Field label={t('rcv_receiver')} value={row.receiver} />
            </div>
            <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 pt-2 text-sm sm:grid-cols-3">
              <Field label={t('rcv_vehicle')} value={row.vehicle} />
              <Field label={t('rcv_driverName')} value={row.driverName} />
              <Field label={t('rcv_driverPhone')} value={row.driverPhone} />
            </div>

            <TableScroller wrapClassName="mt-4 rounded-xl border border-slate-200" className="overflow-x-auto">
              {/* Only the product name is allowed to take the space it needs
                  and wrap; everything else is a number or a code and stays on
                  one line, so no column can be squeezed off the right edge. */}
              <table className="w-full min-w-[720px] table-auto text-sm">
                <thead className="table-header">
                  <tr>
                    <th className="w-10 px-3 py-2.5 text-left">#</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-left">{t('rlg_colCode')}</th>
                    <th className="px-3 py-2.5 text-left">{t('purchase_colProduct')}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-left">{t('pending_colPo')}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">{t('pending_colOrdered')}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">{t('rcv_now')}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">{t('rcv_after')}</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">{t('rlg_colValue')}</th>
                  </tr>
                </thead>
                <tbody>
                  {row.lines.map((line, index) => (
                    <tr key={line.id} className="table-row align-top">
                      <td className="px-3 py-2 text-slate-500">{index + 1}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600">{line.code}</td>
                      <td className="break-words px-3 py-2 font-medium text-slate-800">{line.name}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-600">{line.siNo}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-600">{line.ordered}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-800">{line.qty}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-600">
                        {line.pendingAfter === null ? <NoValue /> : line.pendingAfter}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-700">{formatCurr(line.value)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-neutral-50 font-bold">
                    <td className="whitespace-nowrap px-3 py-2.5" colSpan={5}>{t('rlg_memoTotal')}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{row.qty}</td>
                    <td className="px-3 py-2.5" />
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{formatCurr(row.amount)}</td>
                  </tr>
                </tfoot>
              </table>
            </TableScroller>

            {row.notes && (
              <p className="mt-3 text-sm text-slate-600"><b>{t('common_note')}:</b> {row.notes}</p>
            )}
          </div>
        </div>
      </div>
    )
  }
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="font-semibold text-slate-700">{label}:</span>{' '}
      <span className="text-slate-600">{value || '-'}</span>
    </div>
  )
}

function IconButton({ label, onClick, children, danger, disabled }: {
  label: string
  onClick: () => void
  children: React.ReactNode
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-lg p-2 text-slate-500 transition-colors disabled:opacity-40 ${
        danger ? 'hover:bg-red-50 hover:text-brand-red' : 'hover:bg-neutral-100 hover:text-slate-800'
      }`}
    >
      {children}
    </button>
  )
}
