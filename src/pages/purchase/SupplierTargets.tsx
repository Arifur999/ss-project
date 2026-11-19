import React, { useEffect, useMemo, useState } from 'react'
import { PencilSimpleIcon as Edit2, PlusIcon as Plus, TrashIcon as Trash2 } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import TableSkeleton from '../../components/TableSkeleton'
import { NoValue, ZeroAmount } from '../../components/CellValue'
import { confirmAction } from '../../components/ConfirmDialog'
import { supabase } from '../../lib/supabase'
import { useLang } from '../../context/LanguageContext'
import SupplierTargetModal from '../../components/SupplierTargetModal'
import { monthKeyOf, monthsInPeriod, type TargetRow } from '../../lib/supplierTargets'

/**
 * Purchase targets: what was agreed with each supplier, month by month.
 *
 * Deliberately a plain list, the way the design has it. The headline figures
 * and the progress bars live on the supplier's own book, where the owner is
 * looking at one supplier and the numbers mean something; repeating them here
 * over every supplier at once would be four more figures to read and no
 * question answered.
 */
export default function SupplierTargets() {
  const { t, formatCurr, monthShort } = useLang()

  const [targets, setTargets] = useState<TargetRow[]>([])
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<TargetRow | null>(null)

  useEffect(() => { void loadAll() }, [])

  async function loadAll() {
    try {
      setLoading(true)
      const [tgtRes, supRes] = await Promise.all([
        supabase.from('purchase_targets').select('*'),
        supabase.from('suppliers').select('id, name, company_name').eq('is_active', true),
      ])
      if (tgtRes.error) throw tgtRes.error
      setTargets(tgtRes.data || [])
      setSuppliers(supRes.data || [])
    } catch (error: any) {
      toast.error(error?.message || 'Could not load targets')
    } finally {
      setLoading(false)
    }
  }

  const nameOf = useMemo(
    () => new Map(suppliers.map(row => [String(row.id), row.company_name || row.name || ''])),
    [suppliers]
  )

  const thisMonth = monthKeyOf(new Date())

  const rows = useMemo(() => {
    return targets
      .map(row => {
        const months = monthsInPeriod(row)
        const total = Number(row.total_amount || 0)
        return {
          row,
          id: String(row.id || ''),
          name: nameOf.get(String(row.supplier_id || '')) || '',
          months,
          total,
          monthly: months > 0 ? total / months : 0,
          startKey: `${row.start_year}-${String(row.start_month).padStart(2, '0')}`,
        }
      })
      // Newest agreement first, which is the one being worked to.
      .sort((left, right) => right.startKey.localeCompare(left.startKey) || left.name.localeCompare(right.name))
  }, [targets, nameOf])

  async function remove(row: { id: string; name: string }) {
    const ok = await confirmAction({
      title: t('supplier_removeTarget'),
      message: row.name,
      confirmText: t('common_delete', 'Delete'),
    })
    if (!ok) return
    const { error } = await supabase.from('purchase_targets').delete().eq('id', row.id)
    if (error) { toast.error(error.message); return }
    toast.success(t('common_deleted', 'Deleted'))
    await loadAll()
  }

  /** "Apr 2026 – Sep 2026", or the single month when that is all it covers. */
  const periodText = (row: TargetRow) => {
    const from = `${monthShort(Number(row.start_month))} ${row.start_year}`
    const to = `${monthShort(Number(row.end_month))} ${row.end_year}`
    return from === to ? from : `${from} – ${to}`
  }

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={t('supplier_tgTitle')}
        actions={
          <button
            type="button"
            onClick={() => { setEditing(null); setModalOpen(true) }}
            className="btn-primary h-10"
          >
            <Plus size={16} /> {t('supplier_addTarget')}
          </button>
        }
      />

      <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
        <div className="border-b border-slate-100 p-4 font-semibold text-slate-800">{t('supplier_allTargets')}</div>
        <table className="w-full min-w-[760px] text-sm">
          <thead className="table-header">
            <tr>
              <th className="px-4 py-3 text-left" style={{ width: 48 }}>#</th>
              <th className="px-4 py-3 text-left">{t('supplier_colSupplier')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colPeriod')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colTotalTg')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colMonthly')}</th>
              <th className="px-4 py-3 text-center" style={{ width: 90 }}>{t('supplier_colActions')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && <TableSkeleton rows={5} cols={6} />}
            {!loading && rows.map((row, index) => (
              <tr key={row.id} className="table-row">
                <td className="px-4 py-2.5 text-slate-500">{index + 1}</td>
                <td className="px-4 py-2.5 font-semibold text-slate-800">{row.name || <NoValue />}</td>
                <td className="px-4 py-2.5 text-slate-600">{periodText(row.row)}</td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                  {row.total === 0 ? <ZeroAmount /> : formatCurr(row.total)}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <div className="font-semibold tabular-nums">{formatCurr(row.monthly)}</div>
                  <div className="text-[12.5px] text-slate-500">
                    {t('supplier_perMonth')}
                    {row.months > 1 && ` · ${t('supplier_nMonths').replace('{n}', String(row.months))}`}
                  </div>
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex items-center justify-center gap-1">
                    <button
                      type="button"
                      onClick={() => { setEditing(row.row); setModalOpen(true) }}
                      aria-label={t('supplier_editTarget')}
                      className="icon-btn"
                    >
                      <Edit2 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(row)}
                      aria-label={t('supplier_removeTarget')}
                      className="icon-btn text-brand-red"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">{t('supplier_noTargets')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </TableScroller>

      <SupplierTargetModal
        isOpen={modalOpen}
        onClose={() => { setModalOpen(false); setEditing(null) }}
        onSaved={loadAll}
        suppliers={suppliers}
        existing={targets}
        editing={editing}
        monthKey={thisMonth}
      />
    </div>
  )
}
