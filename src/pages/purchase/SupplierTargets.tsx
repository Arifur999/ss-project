import React, { useEffect, useMemo, useState } from 'react'
import { PencilSimpleIcon as Edit2, PlusIcon as Plus, TrashIcon as Trash2 } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import Modal from '../../components/Modal'
import { confirmAction } from '../../components/ConfirmDialog'
import SearchableSelect from '../../components/SearchableSelect'
import TableScroller from '../../components/TableScroller'
import TableSkeleton from '../../components/TableSkeleton'
import { NoValue, ZeroAmount } from '../../components/CellValue'
import { supabase } from '../../lib/supabase'
import { useLang } from '../../context/LanguageContext'
import { roundTaka } from '../../lib/utils'
import { isCreditedCommission } from '../../lib/supplierBook'
import {
  monthKeyOf,
  monthlyTargetFor,
  monthsInPeriod,
  periodFromMonthly,
  targetLine,
  targetState,
  type TargetRow,
} from '../../lib/supplierTargets'

/**
 * Purchase targets: what was agreed with each supplier, and what it is worth.
 *
 * The app has stored targets for a long time but only as a number to buy
 * against. What the supplier pays for meeting one lived in somebody's memory
 * and was typed in by hand when the money arrived - which is why the Suppliers
 * page could never say "buy this much more and you earn that".
 *
 * The form asks for a monthly figure because that is how the agreement is
 * made. The table stores one total for the whole stretch, so the two are
 * converted in lib/supplierTargets where a test holds the round trip: what the
 * owner typed is what they see when they open it again.
 */

type Rule = 'none' | 'percent' | 'fixed'

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1)

const emptyForm = (monthKey: string) => ({
  supplier_id: '',
  monthly: 0,
  rule: 'percent' as Rule,
  commission: 0,
  start_year: Number(monthKey.slice(0, 4)),
  start_month: Number(monthKey.slice(5, 7)),
  end_year: Number(monthKey.slice(0, 4)),
  end_month: 12,
})

export default function SupplierTargets() {
  const { t, formatCurr, monthShort } = useLang()

  const [targets, setTargets] = useState<TargetRow[]>([])
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [purchases, setPurchases] = useState<any[]>([])
  const [incomes, setIncomes] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const thisMonth = monthKeyOf(new Date())
  const [showModal, setShowModal] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm(thisMonth))
  const [saving, setSaving] = useState(false)

  useEffect(() => { void loadAll() }, [])

  async function loadAll() {
    try {
      setLoading(true)
      const [tgtRes, supRes, poRes, incRes] = await Promise.all([
        supabase.from('purchase_targets').select('*'),
        supabase.from('suppliers').select('id, name, company_name').eq('is_active', true),
        supabase.from('purchases').select('id, date, supplier_id, purchase_items(*)'),
        supabase.from('other_incomes').select('id, supplier_id, income_type, amount, date, account_id, damage_entry_id'),
      ])
      if (tgtRes.error) throw tgtRes.error

      setTargets(tgtRes.data || [])
      setSuppliers(supRes.data || [])
      setPurchases(poRes.data || [])
      setIncomes(incRes.data || [])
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

  /** What each supplier bought this month: bills, plus commission they credited. */
  const boughtThisMonth = useMemo(() => {
    const totals = new Map<string, number>()
    const inMonth = (value: unknown) => String(value || '').slice(0, 7) === thisMonth

    for (const purchase of purchases) {
      if (!inMonth(purchase.date)) continue
      const id = String(purchase.supplier_id || '')
      const value = (purchase.purchase_items || []).reduce(
        (sum: number, item: any) => sum + roundTaka(item.total_amount) - roundTaka(item.sp_amount),
        0
      )
      totals.set(id, roundTaka((totals.get(id) || 0) + value))
    }
    // Credited commission counts toward the target: the supplier puts it into
    // your account with them and goods can be bought with it. Commission paid
    // in cash does not - that money never bought anything from them.
    for (const income of incomes) {
      if (!inMonth(income.date) || !isCreditedCommission(income)) continue
      const id = String(income.supplier_id || '')
      totals.set(id, roundTaka((totals.get(id) || 0) + roundTaka(income.amount)))
    }
    return totals
  }, [purchases, incomes, thisMonth])

  /** One row per stored target, with this month's standing worked out. */
  const rows = useMemo(() => {
    return targets
      .map(row => {
        const supplierId = String(row.supplier_id || '')
        const state = targetState(row, thisMonth)
        const monthly = monthlyTargetFor([row], supplierId, thisMonth)
        const bought = boughtThisMonth.get(supplierId) || 0
        return {
          row,
          id: String(row.id || ''),
          supplierId,
          name: nameOf.get(supplierId) || '',
          months: monthsInPeriod(row),
          state,
          // Null outside the period: a finished target has no "this month".
          line: monthly ? targetLine(monthly, bought) : null,
          monthly,
        }
      })
      // Running first, then upcoming, then finished - the order the owner cares
      // about, rather than whatever order the API returned.
      .sort((left, right) => {
        const rank = { running: 0, upcoming: 1, finished: 2 }
        return rank[left.state] - rank[right.state] || left.name.localeCompare(right.name)
      })
  }, [targets, nameOf, boughtThisMonth, thisMonth])

  const kpi = useMemo(() => {
    const live = rows.filter(row => row.line)
    const target = roundTaka(live.reduce((sum, row) => sum + (row.line?.target || 0), 0))
    const bought = roundTaka(live.reduce((sum, row) => sum + (row.line?.bought || 0), 0))
    const met = live.filter(row => row.line?.met)
    return {
      target,
      bought,
      percent: target > 0 ? Math.min(100, Math.round((bought / target) * 100)) : 0,
      metCount: met.length,
      liveCount: live.length,
      // Only targets already met: commission on an unmet target is not earned
      // yet, and adding it here would promise money that may never arrive.
      commission: roundTaka(met.reduce((sum, row) => sum + (row.line?.commission || 0), 0)),
    }
  }, [rows])

  const supplierOptions = useMemo(
    () => suppliers.map(row => ({ value: String(row.id), label: row.company_name || row.name || '' })),
    [suppliers]
  )

  function openNew() {
    setEditingId(null)
    setForm(emptyForm(thisMonth))
    setShowModal(true)
  }

  function openEdit(row: TargetRow) {
    const supplierId = String(row.supplier_id || '')
    // Read back through the same division the page displays, so the form opens
    // on the monthly figures that were typed rather than the stored totals.
    const monthly = monthlyTargetFor([row], supplierId, `${row.start_year}-${String(row.start_month).padStart(2, '0')}`)
    setEditingId(String(row.id || ''))
    setForm({
      supplier_id: supplierId,
      monthly: monthly?.target || 0,
      rule: (String(row.commission_rule || 'none') as Rule),
      commission: monthly?.value || 0,
      start_year: Number(row.start_year || 0),
      start_month: Number(row.start_month || 1),
      end_year: Number(row.end_year || 0),
      end_month: Number(row.end_month || 12),
    })
    setShowModal(true)
  }

  async function save() {
    if (!form.supplier_id) { toast.error(t('supplier_errTgSup')); return }
    if (!form.monthly || form.monthly <= 0) { toast.error(t('supplier_tgErr')); return }
    if (form.end_year * 12 + form.end_month < form.start_year * 12 + form.start_month) {
      toast.error(t('supplier_errTgRange'))
      return
    }

    const figures = periodFromMonthly({
      monthly: form.monthly,
      commission: form.rule === 'none' ? 0 : form.commission,
      rule: form.rule,
      start_year: form.start_year,
      start_month: form.start_month,
      end_year: form.end_year,
      end_month: form.end_month,
    })

    const payload = {
      supplier_id: form.supplier_id,
      start_year: form.start_year,
      start_month: form.start_month,
      end_year: form.end_year,
      end_month: form.end_month,
      total_amount: figures.total_amount,
      commission_rule: form.rule,
      commission_value: figures.commission_value,
    }

    try {
      setSaving(true)
      const { error } = editingId
        ? await supabase.from('purchase_targets').update(payload).eq('id', editingId)
        : await supabase.from('purchase_targets').insert(payload)
      if (error) throw error

      toast.success(editingId ? t('common_updated') : t('supplier_tgSaved'))
      setShowModal(false)
      setEditingId(null)
      await loadAll()
    } catch (error: any) {
      toast.error(error?.message || 'Failed to save target')
    } finally {
      setSaving(false)
    }
  }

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

  /** "Apr 2026 – Sep 2026", through the language's own month names. */
  const periodText = (row: TargetRow) =>
    `${monthShort(Number(row.start_month))} ${row.start_year} – ${monthShort(Number(row.end_month))} ${row.end_year}`

  const ruleText = (row: TargetRow, monthlyValue: number) => {
    const rule = String(row.commission_rule || 'none')
    if (rule === 'percent') return t('supplier_rulePct').replace('{v}', String(monthlyValue))
    if (rule === 'fixed') return t('supplier_ruleFix').replace('{v}', formatCurr(monthlyValue))
    return t('supplier_ruleNone')
  }

  const stateText: Record<'running' | 'upcoming' | 'finished', string> = {
    running: t('supplier_stActive'),
    upcoming: t('supplier_stNext'),
    finished: t('supplier_stDone'),
  }

  // The preview under the form, in the owner's own terms. Written before the
  // target is saved so a wrong rule is caught while it is still a draft.
  const previewFigures = periodFromMonthly({
    monthly: form.monthly,
    commission: form.rule === 'none' ? 0 : form.commission,
    rule: form.rule,
    start_year: form.start_year, start_month: form.start_month,
    end_year: form.end_year, end_month: form.end_month,
  })
  const previewCommission = form.rule === 'percent'
    ? roundTaka((form.monthly * form.commission) / 100)
    : form.rule === 'fixed' ? roundTaka(form.commission) : 0
  const preview = !form.monthly || form.rule === 'none' || !form.commission
    ? t('supplier_tfPrevNone')
    : form.rule === 'percent'
      ? t('supplier_tfPrevPct')
        .replace('{t}', formatCurr(form.monthly))
        .replace('{p}', String(form.commission))
        .replace('{c}', formatCurr(previewCommission))
      : t('supplier_tfPrevFix')
        .replace('{t}', formatCurr(form.monthly))
        .replace('{c}', formatCurr(previewCommission))

  return (
    <div className="p-4 sm:p-6">
      <PageHeader
        title={t('supplier_tgTitle')}
        subtitle={t('supplier_tgSub')}
        actions={
          <button type="button" onClick={openNew} className="btn-primary h-10">
            <Plus size={16} /> {t('supplier_addTarget')}
          </button>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card label={t('supplier_kTgTarget')} value={formatCurr(kpi.target)} sub={periodTextThisMonth(thisMonth, monthShort)} />
        <Card
          label={t('supplier_kTgBought')}
          value={formatCurr(kpi.bought)}
          sub={t('supplier_ofTarget').replace('{p}', `${kpi.percent}%`)}
        />
        <Card
          label={t('supplier_kTgHit')}
          value={t('supplier_hitOf').replace('{a}', String(kpi.metCount)).replace('{b}', String(kpi.liveCount))}
          sub={t('supplier_kTgHitSub')}
          tone="green"
        />
        <Card label={t('supplier_kTgComm')} value={formatCurr(kpi.commission)} sub={t('supplier_kTgCommSub')} tone="blue" />
      </div>

      <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
        <div className="border-b border-slate-100 p-4 font-semibold text-slate-800">{t('supplier_allTargets')}</div>
        <table className="w-full min-w-[1040px] text-sm">
          <thead className="table-header">
            <tr>
              <th className="px-4 py-3 text-left" style={{ width: 48 }}>#</th>
              <th className="px-4 py-3 text-left">{t('supplier_spTitle')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colPeriod')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colMonthly')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colRule')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colThisMonth')}</th>
              <th className="px-4 py-3 text-left">{t('supplier_colState')}</th>
              <th className="px-4 py-3 text-right">{t('supplier_colActions')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && <TableSkeleton rows={5} cols={8} />}
            {!loading && rows.map((row, index) => (
              <tr key={row.id} className="table-row">
                <td className="px-4 py-2.5 font-medium text-slate-500">{index + 1}</td>
                <td className="px-4 py-2.5 font-semibold text-slate-800">{row.name || <NoValue />}</td>
                <td className="px-4 py-2.5 text-slate-600">{periodText(row.row)}</td>
                <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                  {row.monthly ? formatCurr(row.monthly.target) : <ZeroAmount />}
                </td>
                <td className="px-4 py-2.5 text-slate-600">{ruleText(row.row, row.monthly?.value || 0)}</td>
                <td className="px-4 py-2.5">
                  {row.line ? (
                    <div className="min-w-[180px]">
                      <div className="flex items-baseline justify-between gap-2 text-xs">
                        <span className="tabular-nums text-slate-700">
                          {t('supplier_tLine')
                            .replace('{b}', formatCurr(row.line.bought))
                            .replace('{t}', formatCurr(row.line.target))}
                        </span>
                        <span className={`font-semibold ${row.line.met ? 'text-brand-green' : 'text-slate-500'}`}>
                          {row.line.percent}%
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={row.line.met ? 'h-full rounded-full bg-brand-green' : 'h-full rounded-full bg-navy-900'}
                          style={{ width: `${row.line.percent}%` }}
                        />
                      </div>
                      {row.line.commission > 0 && (
                        <p className={`mt-1 text-xs ${row.line.met ? 'font-semibold text-brand-green' : 'text-slate-500'}`}>
                          {row.line.met
                            ? t('supplier_tCommHit').replace('{c}', formatCurr(row.line.commission))
                            : t('supplier_tCommMiss')
                              .replace('{r}', formatCurr(row.line.remaining))
                              .replace('{c}', formatCurr(row.line.commission))}
                        </p>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">—</span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${stateTone(row.state)}`}>
                    {stateText[row.state]}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <button type="button" onClick={() => openEdit(row.row)} aria-label={t('supplier_edit')} className="icon-btn">
                      <Edit2 size={14} />
                    </button>
                    <button type="button" onClick={() => void remove(row)} aria-label={t('supplier_removeTarget')} className="icon-btn text-brand-red">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={8} className="py-10 text-center text-slate-400">{t('supplier_noTargets')}</td></tr>
            )}
          </tbody>
        </table>
      </TableScroller>

      <Modal
        isOpen={showModal}
        onClose={() => { setShowModal(false); setEditingId(null) }}
        title={editingId ? t('supplier_editTarget') : t('supplier_addTarget')}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-500">{t('supplier_tgPickSub')}</p>

          <div>
            <label className="label">{t('supplier_spTitle')}</label>
            <SearchableSelect
              value={form.supplier_id}
              onChange={value => setForm({ ...form, supplier_id: value })}
              options={supplierOptions}
              placeholder={t('supplier_pickSupplier')}
            />
          </div>

          <div>
            <label className="label">{t('supplier_monthlyTarget')}</label>
            <input
              type="number"
              min={0}
              className="input"
              value={form.monthly || ''}
              onChange={event => setForm({ ...form, monthly: Number(event.target.value) })}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('supplier_fromMonth')}</label>
              <div className="flex gap-2">
                <select className="input" value={form.start_month} onChange={event => setForm({ ...form, start_month: Number(event.target.value) })}>
                  {MONTHS.map(month => <option key={month} value={month}>{monthShort(month)}</option>)}
                </select>
                <input
                  type="number" className="input w-24" value={form.start_year}
                  onChange={event => setForm({ ...form, start_year: Number(event.target.value) })}
                />
              </div>
            </div>
            <div>
              <label className="label">{t('supplier_toMonth')}</label>
              <div className="flex gap-2">
                <select className="input" value={form.end_month} onChange={event => setForm({ ...form, end_month: Number(event.target.value) })}>
                  {MONTHS.map(month => <option key={month} value={month}>{monthShort(month)}</option>)}
                </select>
                <input
                  type="number" className="input w-24" value={form.end_year}
                  onChange={event => setForm({ ...form, end_year: Number(event.target.value) })}
                />
              </div>
            </div>
          </div>

          <div>
            <label className="label">{t('supplier_commRule')}</label>
            <div className="grid grid-cols-3 gap-2">
              <RuleChoice active={form.rule === 'percent'} onClick={() => setForm({ ...form, rule: 'percent' })} label={t('supplier_tPct')} />
              <RuleChoice active={form.rule === 'fixed'} onClick={() => setForm({ ...form, rule: 'fixed' })} label={t('supplier_tFix')} />
              <RuleChoice active={form.rule === 'none'} onClick={() => setForm({ ...form, rule: 'none', commission: 0 })} label={t('supplier_ruleNone')} />
            </div>
          </div>

          {form.rule !== 'none' && (
            <div>
              <label className="label">{form.rule === 'percent' ? t('supplier_valPct') : t('supplier_valFix')}</label>
              <input
                type="number"
                min={0}
                step={form.rule === 'percent' ? 0.1 : 1}
                className="input"
                value={form.commission || ''}
                onChange={event => setForm({ ...form, commission: Number(event.target.value) })}
              />
            </div>
          )}

          <p className="rounded-lg bg-neutral-50 p-3 text-xs text-slate-600">{preview}</p>
          {/* Said plainly, because the form takes monthly figures and the row
              stored is for the whole stretch. An owner who later reads the
              total somewhere else should not be surprised by it. */}
          {form.monthly > 0 && (
            <p className="text-xs text-slate-400">
              {t('supplier_tgStored')
                .replace('{n}', String(previewFigures.months))
                .replace('{total}', formatCurr(previewFigures.total_amount))}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => { setShowModal(false); setEditingId(null) }}>
              {t('common_cancel', 'Cancel')}
            </button>
            <button type="button" className="btn-primary" disabled={saving} onClick={() => void save()}>
              {t('supplier_saveTarget')}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

function Card({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: 'green' | 'blue' }) {
  const colour = tone === 'green' ? 'text-brand-green' : tone === 'blue' ? 'text-brand-blue' : 'text-slate-800'
  return (
    <div className="card">
      <p className="text-[13px] font-medium text-slate-600">{label}</p>
      <p className={`mt-1.5 text-[22px] font-bold tabular-nums ${colour}`}>{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  )
}

function RuleChoice({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
        active ? 'border-navy-900 bg-neutral-50 text-slate-800 ring-2 ring-navy-900/10' : 'border-slate-200 text-slate-600 hover:bg-neutral-50'
      }`}
    >
      {label}
    </button>
  )
}

function stateTone(state: 'running' | 'upcoming' | 'finished') {
  if (state === 'running') return 'bg-green-50 text-brand-green'
  if (state === 'upcoming') return 'bg-blue-50 text-brand-blue'
  return 'bg-neutral-100 text-slate-500'
}

/** "Nov 2026" for the card subtitles. */
function periodTextThisMonth(monthKey: string, monthShort: (month: number) => string) {
  return `${monthShort(Number(monthKey.slice(5, 7)))} ${monthKey.slice(0, 4)}`
}
