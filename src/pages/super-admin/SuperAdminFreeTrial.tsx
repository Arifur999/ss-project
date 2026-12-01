import React, { useEffect, useMemo, useState } from 'react'
import DayRangeFilter, { NewBadge, SortSelect } from '../../components/DayRangeFilter'
import { countByDayRange, friendlyWhen, inDayRange, type DayRange } from '../../lib/dayRange'
import { OWNER_ORDERS, OWNER_ORDER_LABELS, orderOwners, type OwnerOrder } from '../../lib/ownerOrder'
import { ShowMore, SortHeading } from '../../components/ShowMore'
import { useShowMore } from '../../lib/useShowMore'
import { ProhibitIcon as Ban, CheckCircleIcon as CheckCircle2, ArrowsClockwiseIcon as RefreshCw, MagnifyingGlassIcon as Search, ClockCounterClockwiseIcon as TimerReset } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import PageHeader from '../../components/PageHeader'
import TableScroller from '../../components/TableScroller'
import { confirmAction } from '../../components/ConfirmDialog'
import { LiveOwner, OwnerStatus, daysLeft, formatDate, loadOwners, statusLabel } from './superAdminLive'
import { grantTrialExtension, updateOwnerSubscription } from '../../services/admin.services'

const statusClass: Record<OwnerStatus, string> = {
  unstarted: 'badge-slate',
  pending: 'badge-orange',
  active: 'badge-green',
  trial: 'badge-blue',
  expired: 'badge-orange',
  blocked: 'badge-red',
  suspended: 'badge-red',
}

// Super-admin "Free Trial" page: everyone who is on (or started) the free
// trial, with their captured contact info and quick moderation actions.
export default function SuperAdminFreeTrial() {
  const [owners, setOwners] = useState<LiveOwner[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  // Newest registration first: this page is opened to see who has signed up.
  const [order, setOrder] = useState<OwnerOrder>('newest')
  // Which day they registered: "who came today, who came yesterday".
  const [joined, setJoined] = useState<DayRange>('all')

  useEffect(() => {
    refresh()
  }, [])

  async function refresh() {
    try {
      setLoading(true)
      const result = await loadOwners()
      setOwners(result.owners)
    } catch (err: any) {
      toast.error(err.message || 'Failed to load free-trial users')
    } finally {
      setLoading(false)
    }
  }

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase()
    return owners
      .filter(owner => owner.planType === 'free_trial')
      .filter(owner => !q || [owner.name, owner.email, owner.phone, owner.address, owner.business].some(v => String(v).toLowerCase().includes(q)))
  }, [owners, query])
  // The numbers on the day buttons, counted before the day filter is applied.
  const dayCounts = useMemo(() => countByDayRange(searched, owner => owner.joinedAt), [searched])
  const trialOwners = useMemo(() => {
    const matching = searched.filter(owner => inDayRange(owner.joinedAt, joined))
    return orderOwners(matching, { joinedOf: owner => owner.joinedAt, expiryOf: owner => owner.expiryDate }, order)
  }, [searched, order, joined])
  const more = useShowMore(trialOwners)

  async function runAction(ownerId: string, payload: Record<string, any>, successMessage: string) {
    setBusyId(ownerId)
    try {
      await updateOwnerSubscription(ownerId, payload)
      toast.success(successMessage)
      await refresh()
    } catch (err: any) {
      toast.error(err.message || 'Action failed')
    } finally {
      setBusyId(null)
    }
  }

  async function banOwner(owner: LiveOwner) {
    if (!(await confirmAction({ message: `Ban ${owner.name}? They will lose access until unbanned.` }))) return
    await runAction(owner.owner_id, { status: 'blocked', plan_status: 'suspended', blocked_reason: 'Banned by super admin' }, 'User banned')
  }

  async function unbanOwner(owner: LiveOwner) {
    const now = new Date().toISOString()
    await runAction(owner.owner_id, { status: 'active', plan_status: 'active', blocked_reason: '', expiry_date: owner.expiryDate || now }, 'User unbanned')
  }

  async function extendTrial(owner: LiveOwner) {
    setBusyId(owner.owner_id)
    try {
      await grantTrialExtension(owner.owner_id)
      toast.success('Granted +7 days trial')
      await refresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to grant trial')
    } finally {
      setBusyId(null)
    }
  }

  const activeCount = trialOwners.filter(o => o.effectiveStatus === 'active').length

  return (
    <div className="p-6">
      <PageHeader title="Free Trial" subtitle="Owners who started the free trial" />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search by name, email, phone, address..."
            className="input pl-9"
          />
        </div>
        <span className="text-sm text-slate-600">Total: <b>{trialOwners.length}</b> · Active: <b className="text-brand-green">{activeCount}</b></span>
        <button onClick={refresh} className="btn-secondary bg-white flex items-center gap-2"><RefreshCw size={15} /> Refresh</button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <DayRangeFilter label="Registered" value={joined} onChange={setJoined} counts={dayCounts} />
        <span className="ml-auto"><SortSelect value={order} onChange={setOrder} options={OWNER_ORDERS.map(order => ({ value: order, label: OWNER_ORDER_LABELS[order] }))} /></span>
      </div>

      <TableScroller wrapClassName="card p-0" className="overflow-x-auto">
        {loading ? (
          <div className="flex items-center justify-center h-32">
            <div className="animate-spin w-6 h-6 border-4 border-brand-green border-t-transparent rounded-full" />
          </div>
        ) : (
          <table className="w-full text-sm min-w-[980px]">
            <thead className="table-header">
              <tr className="whitespace-nowrap">
                <th className="text-left py-3 px-4 w-12">#</th>
                <th className="text-left py-3 px-4">Name</th>
                <th className="text-left py-3 px-4">Email</th>
                <th className="text-left py-3 px-4">Phone</th>
                <th className="text-left py-3 px-4">Address</th>
                <th className="text-left py-3 px-4">Trial Start</th>
                <th className="text-right py-3 px-4"><SortHeading label="Days Left" align="right" active={order === 'endingSoon' || order === 'mostDaysLeft'} direction={order === 'mostDaysLeft' ? 'desc' : 'asc'} onToggle={() => setOrder(current => (current === 'endingSoon' ? 'mostDaysLeft' : 'endingSoon'))} /></th>
                <th className="text-center py-3 px-4">Status</th>
                <th className="text-center py-3 px-4">Actions</th>
              </tr>
            </thead>
            <tbody>
              {more.visible.map((owner, index) => {
                const remaining = daysLeft(owner.expiryDate)
                const isBanned = owner.effectiveStatus === 'blocked' || owner.effectiveStatus === 'suspended'
                return (
                  <tr key={owner.owner_id} className="table-row">
                    <td className="py-2.5 px-4 text-slate-500">{index + 1}</td>
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-800">{owner.name}<NewBadge joinedAt={owner.joinedAt} /></p>
                      <p className="whitespace-nowrap text-xs text-slate-400">Registered {friendlyWhen(owner.joinedAt) || formatDate(owner.joinedAt)}</p>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">{owner.email}</td>
                    <td className="py-2.5 px-4 text-slate-600">{owner.phone}</td>
                    <td className="py-2.5 px-4 text-slate-600 max-w-[220px] truncate" title={owner.address}>{owner.address}</td>
                    <td className="py-2.5 px-4 text-slate-600">{formatDate(owner.trialStart)}</td>
                    <td className={`py-2.5 px-4 text-right font-semibold ${remaining < 0 ? 'text-brand-red' : remaining <= 2 ? 'text-brand-blue' : 'text-slate-700'}`}>
                      {remaining < 0 ? 'Expired' : `${remaining} day${remaining === 1 ? '' : 's'}`}
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      <span className={statusClass[owner.effectiveStatus]}>{statusLabel(owner.effectiveStatus)}</span>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => extendTrial(owner)}
                          disabled={busyId === owner.owner_id}
                          title="Grant +7 days trial"
                          className="rounded-md border border-slate-200 bg-slate-100 p-1.5 text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                        >
                          <TimerReset size={14} />
                        </button>
                        {isBanned ? (
                          <button
                            onClick={() => unbanOwner(owner)}
                            disabled={busyId === owner.owner_id}
                            title="Unban"
                            className="rounded-md border border-green-100 bg-green-50 p-1.5 text-brand-green hover:bg-neutral-100 disabled:opacity-50"
                          >
                            <CheckCircle2 size={14} />
                          </button>
                        ) : (
                          <button
                            onClick={() => banOwner(owner)}
                            disabled={busyId === owner.owner_id}
                            title="Ban"
                            className="rounded-md border border-red-100 bg-red-50 p-1.5 text-brand-red hover:bg-red-100 disabled:opacity-50"
                          >
                            <Ban size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {trialOwners.length === 0 && (
                <tr><td colSpan={9} className="text-center py-10 text-slate-400">No free-trial users yet</td></tr>
              )}
              <ShowMore colSpan={9} remaining={more.remaining} step={more.step} onClick={more.showMore} />
            </tbody>
          </table>
        )}
      </TableScroller>
    </div>
  )
}
