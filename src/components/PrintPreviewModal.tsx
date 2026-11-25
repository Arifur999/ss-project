import React from 'react'
import { PrinterIcon as Printer, XIcon as X } from '@phosphor-icons/react'
import TableScroller from './TableScroller'
import { printTable, type PrintColumn } from '../lib/printTable'
import { readRememberedBusinessName } from '../lib/businessBrand'
import { useLang } from '../context/LanguageContext'

export interface PrintPreviewData {
  /** What the sheet is called, printed in capitals at the top. */
  title: string
  /** Which slice of the book this is: period · supplier · "search". */
  filter: string
  columns: PrintColumn[]
  rows: (string | number)[][]
  /** The one-line summary under the table, e.g. "Memos: 12 · Qty: 140". */
  foot: string
  /** The bold row inside the printed table, when the sheet has one. */
  totalRow?: (string | number)[]
}

/**
 * See the sheet before printing it.
 *
 * Every other list on the site prints straight to the browser dialog. These
 * two show the page first, because what they print is a filtered view - a
 * fortnight, one supplier, a search - and the mistake they invite is printing
 * the wrong slice. The preview shows the filter line it is about to print, so
 * that is visible before the paper comes out rather than after.
 */
export default function PrintPreviewModal({
  data, onClose,
}: {
  data: PrintPreviewData | null
  onClose: () => void
}) {
  const { t } = useLang()
  if (!data) return null

  const business = readRememberedBusinessName()

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative my-6 w-full max-w-4xl rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h3 className="text-lg font-semibold text-slate-800">{t('rlg_printPreview', 'Print preview')}</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-primary h-9"
              onClick={() => printTable({
                title: data.title,
                subtitle: data.filter,
                columns: data.columns,
                rows: data.rows,
                totalRow: data.totalRow,
              })}
            >
              <Printer size={15} /> {t('supplier_print')}
            </button>
            <button
              type="button"
              aria-label={t('common_close')}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="px-6 py-5">
          <div className="mb-4 text-center">
            <p className="text-base font-bold text-slate-900">{business}</p>
            <p className="mt-0.5 text-sm font-semibold uppercase tracking-wide text-slate-700">{data.title}</p>
            <p className="mt-0.5 text-xs text-slate-500">{data.filter}</p>
          </div>

          <TableScroller wrapClassName="rounded-xl border border-slate-200" className="max-h-[52vh] overflow-auto">
            <table className="w-full text-xs">
              <thead className="table-header">
                <tr>
                  {data.columns.map((column, index) => (
                    <th key={index} className={`px-3 py-2 ${column.align === 'right' ? 'text-right' : 'text-left'}`}>
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="table-row">
                    {row.map((cell, cellIndex) => (
                      <td
                        key={cellIndex}
                        className={`px-3 py-1.5 ${data.columns[cellIndex]?.align === 'right' ? 'text-right tabular-nums' : 'text-left'}`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
                {data.rows.length === 0 && (
                  <tr>
                    <td colSpan={data.columns.length} className="py-8 text-center text-slate-400">
                      {t('common_noRecords')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </TableScroller>

          <p className="mt-3 text-right text-xs font-semibold text-slate-600">{data.foot}</p>
        </div>
      </div>
    </div>
  )
}
