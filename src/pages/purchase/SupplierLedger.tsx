import React, { useEffect, useMemo, useState } from 'react'
import { BookOpenIcon as BookOpen } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import TableSkeleton from '../../components/TableSkeleton'
import SearchableSelect from '../../components/SearchableSelect'
import { NoValue, ZeroAmount } from '../../components/CellValue'
import { supabase } from '../../lib/supabase'
import { useLang } from '../../context/LanguageContext'
import { printTable } from '../../lib/printTable'
import { supplierLedger, type BookEntry } from '../../lib/supplierBook'

/**
 * One supplier's account over a stretch of dates.
 *
 * The Suppliers page answers "where does this stand"; this one answers "show
 * me what happened between these two dates and prove the balance". The
 * difference that matters is the brought-forward line: a ledger that simply
 * hid the earlier rows would open at zero and every balance under it would be
 * wrong, so what happened before the range is carried in as one line and the
 * arithmetic closes.
 *
 * All of it comes from lib/supplierBook, where a test holds brought forward
 * plus the movement shown equal to the closing balance printed underneath.
 */
export default function SupplierLedger() {
  const { t, formatCurr, formatDateShort } = useLang()

  const [suppliers, setSuppliers] = useState<any[]>([])
  const [purchases, setPurchases] = useState<any[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [incomes, setIncomes] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const [supplierId, setSupplierId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')

  useEffect(() => { void loadAll() }, [])

  async function loadAll() {
    try {
      setLoading(true)
      const [supRes, poRes, payRes, incRes] = await Promise.all([
        supabase.from('suppliers').select('*').eq('is_active', true),
        supabase.from('purchases').select('id, si_no, date, supplier_id, paid_amount, purchase_items(*)'),
        supabase.from('supplier_payments').select('id, supplier_id, amount, date, account_name, notes'),
        supabase.from('other_incomes').select('id, supplier_id, income_type, amount, date, account_id, account_name, notes, damage_entry_id'),
      ])
      if (supRes.error) throw supRes.error
      if (poRes.error) throw poRes.error
      if (payRes.error) throw payRes.error

      setSuppliers(supRes.data || [])
      setPurchases(poRes.data || [])
      setPayments(payRes.data || [])
      setIncomes(incRes.data || [])
    } catch (error: any) {
      toast.error(error?.message || 'Could not load the ledger')
    } finally {
      setLoading(false)
    }
  }

  const supplier = suppliers.find(row => String(row.id) === supplierId)

  const ledger = useMemo(() => {
    if (!supplier) return null
    return supplierLedger({ supplier, purchases, payments, incomes, from, to })
  }, [supplier, purchases, payments, incomes, from, to])

  const supplierOptions = useMemo(
    () => suppliers.map(row => ({ value: String(row.id), label: row.company_name || row.name || '' })),
    [suppliers]
  )

  const kindLabel: Record<BookEntry['kind'], string> = {
    opening: t('supplier_kOpening'),
    bill: t('supplier_kBill'),
    payment: t('supplier_kPay'),
    commission: t('supplier_kCommission'),
    return: t('supplier_kReturn'),
  }

  function print() {
    if (!ledger || !supplier) return
    printTable({
      title: t('supplier_ledTitle'),
      subtitle: `${supplier.company_name || supplier.name}${from || to ? ` · ${from || '…'} – ${to || '…'}` : ''}`,
      columns: [
        { label: t('common_date') },
        { label: t('supplier_colDesc') },
        { label: t('supplier_colBill'), align: 'right' },
        { label: t('supplier_colPaidCut'), align: 'right' },
        { label: t('supplier_colAfter'), align: 'right' },
      ],
      rows: [
        [t('supplier_kBf'), '', '', '', formatCurr(ledger.broughtForward)],
        ...ledger.entries.map(entry => [
          entry.date ? formatDateShort(entry.date) : '',
          `${kindLabel[entry.kind]}${entry.detail ? ` · ${entry.detail}` : ''}`,
          entry.plus ? formatCurr(entry.plus) : '',
          entry.minus ? formatCurr(entry.minus) : '',
          formatCurr(entry.after),
        ]),
      ],
      totalRow: [
        t('supplier_ledTotal'), '',
        formatCurr(ledger.totalPlus),
        formatCurr(ledger.totalMinus),
        formatCurr(ledger.closing),
      ],
    })
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title={t('supplier_ledTitle')} subtitle={t('supplier_bookSub')} />

      <div className="card mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-64">
            <label className="label">{t('supplier_spTitle')}</label>
            <SearchableSelect
              value={supplierId}
              onChange={setSupplierId}
              options={supplierOptions}
              placeholder={t('supplier_pickSupplier')}
            />
          </div>
          <div>
            <label className="label">{t('supplier_ledFrom')}</label>
            <input type="date" className="input h-10 w-auto" value={from} onChange={event => setFrom(event.target.value)} />
          </div>
          <div>
            <label className="label">{t('supplier_ledTo')}</label>
            <input type="date" className="input h-10 w-auto" value={to} onChange={event => setTo(event.target.value)} />
          </div>
          {(from || to) && (
            <button type="button" className="btn-secondary h-10" onClick={() => { setFrom(''); setTo('') }}>
              {t('supplier_ledClear')}
            </button>
          )}
          {ledger && (
            <button type="button" className="btn-secondary h-10 sm:ml-auto" onClick={print}>
              {t('supplier_print')}
            </button>
          )}
        </div>
      </div>

      {/* Nothing is guessed for the owner here. Picking a supplier is the one
          choice this page cannot make on their behalf - defaulting to the first
          in the list would show a real ledger for a supplier they did not ask
          about, which is worse than showing none. */}
      {!supplierId && (
        <div className="card py-14 text-center">
          <BookOpen size={32} className="mx-auto text-slate-300" />
          <p className="mt-3 font-semibold text-slate-700">{t('supplier_ledEmptyT')}</p>
          <p className="mt-1 text-sm text-slate-500">{t('supplier_ledEmptyS')}</p>
        </div>
      )}

      {supplierId && ledger && (
        <>
          <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Figure label={t('supplier_kBf')} value={formatCurr(Math.abs(ledger.broughtForward))} sub={balanceWord(ledger.broughtForward, t)} />
            <Figure label={t('supplier_colBill')} value={formatCurr(ledger.totalPlus)} sub={t('supplier_colPaidCut') + ': ' + formatCurr(ledger.totalMinus)} />
            <Figure
              label={t('supplier_colAvail')}
              value={formatCurr(Math.abs(ledger.closing))}
              sub={balanceWord(ledger.closing, t)}
              tone={ledger.closing < 0 ? 'red' : ledger.closing > 0 ? 'green' : undefined}
            />
          </div>

          <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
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
                {loading && <TableSkeleton rows={5} cols={5} />}
                {!loading && (
                  <tr className="bg-neutral-50">
                    <td className="px-4 py-2.5 text-slate-500">—</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-700">{t('supplier_kBf')}</td>
                    <td className="px-4 py-2.5 text-right"><ZeroAmount /></td>
                    <td className="px-4 py-2.5 text-right"><ZeroAmount /></td>
                    <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${tone(ledger.broughtForward)}`}>
                      {ledger.broughtForward === 0 ? <ZeroAmount /> : formatCurr(Math.abs(ledger.broughtForward))}
                    </td>
                  </tr>
                )}
                {!loading && ledger.entries.map(entry => (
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
                    <td className={`px-4 py-2.5 text-right font-semibold tabular-nums ${tone(entry.after)}`}>
                      {entry.after === 0 ? <ZeroAmount /> : formatCurr(Math.abs(entry.after))}
                    </td>
                  </tr>
                ))}
                {!loading && ledger.entries.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-400">{t('supplier_noBook')}</td>
                  </tr>
                )}
              </tbody>
              {!loading && (
                <tfoot>
                  <tr className="border-t-2 border-slate-200 bg-neutral-50 font-bold">
                    <td className="px-4 py-3" colSpan={2}>{t('supplier_ledTotal')}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCurr(ledger.totalPlus)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-brand-green">{formatCurr(ledger.totalMinus)}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${tone(ledger.closing)}`}>
                      {formatCurr(Math.abs(ledger.closing))}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </TableScroller>

          <p className="mt-3 space-x-2 text-xs text-slate-500">
            <span className="font-semibold text-brand-red">{t('supplier_legOwe')}</span>
            <span>·</span>
            <span className="font-semibold text-brand-green">{t('supplier_legAdv')}</span>
          </p>
        </>
      )}
    </div>
  )
}

function Figure({ label, value, sub, tone: toneName }: { label: string; value: string; sub: string; tone?: 'red' | 'green' }) {
  const colour = toneName === 'red' ? 'text-brand-red' : toneName === 'green' ? 'text-brand-green' : 'text-slate-800'
  return (
    <div className="card">
      <p className="text-[13px] font-medium text-slate-600">{label}</p>
      <p className={`mt-1.5 text-[22px] font-bold tabular-nums ${colour}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  )
}

function tone(balance: number) {
  if (balance < 0) return 'text-brand-red'
  if (balance > 0) return 'text-brand-green'
  return 'text-slate-500'
}

/** Which side of the account a figure sits on, since the sign alone will not say. */
function balanceWord(balance: number, t: (key: string) => string) {
  if (balance < 0) return t('supplier_balOwe')
  if (balance > 0) return t('supplier_balAdv')
  return t('supplier_settled')
}
