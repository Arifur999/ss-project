import React, { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DownloadSimpleIcon as Download, MagnifyingGlassIcon as Search, WarningCircleIcon as Warn } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import DayRangeFilter from '../../../components/DayRangeFilter'
import { ShowMore } from '../../../components/ShowMore'
import { countByDayRange, friendlyWhen, inDayRange, type DayRange } from '../../../lib/dayRange'
import { orderOwners, type OwnerOrder } from '../../../lib/ownerOrder'
import { useShowMore } from '../../../lib/useShowMore'
import { getChurnedCustomers } from '../../../services/admin.services'
import { formatDate, formatLastActive, isOwnerOnline, loadOwners, planTypeLabel, statusLabel, type LiveOwner } from '../superAdminLive'
import { VIEW_LABELS, VIEW_NOTES, VIEW_ORDER, countViews, duplicateIds, inView, type CustomerView } from './customerViews'
import { DaysLeft, PlanPill } from './planBadges'
import { SAAvatar, SACard, SAChips, SAEmpty, SAHead, SAPage, SAPill, SARefresh } from './ui'

// ---------------------------------------------------------------------------
// Customers: every business that signed up, in one list.
//
// Five pages used to cover this (Owners, Free Trial, Active Customers, Churned,
// Manage Owners), each with its own table and its own half of the actions.
// Here they are views of one list, and every action lives on the customer's
// own profile, one click away.
// ---------------------------------------------------------------------------

type PlanFilter = 'all' | 'free_trial' | 'monthly' | 'yearly'

const SORTS: Array<{ value: OwnerOrder; label: string }> = [
  { value: 'newest', label: 'Newest sign-up first' },
  { value: 'oldest', label: 'Oldest sign-up first' },
  { value: 'endingSoon', label: 'Fewest days left' },
  { value: 'mostDaysLeft', label: 'Most days left' },
]

const isView = (value: string | null): value is CustomerView => !!value && (VIEW_ORDER as string[]).includes(value)

export default function SuperAdminCustomers() {
  const [params, setParams] = useSearchParams()
  const [owners, setOwners] = useState<LiveOwner[]>([])
  const [churnedIds, setChurnedIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState(params.get('q') || '')
  const [plan, setPlan] = useState<PlanFilter>('all')
  const [order, setOrder] = useState<OwnerOrder>('newest')
  const [joined, setJoined] = useState<DayRange>('all')
  const view: CustomerView = isView(params.get('view')) ? (params.get('view') as CustomerView) : 'all'

  // The header's search box lands here with ?q=; follow it when it changes.
  useEffect(() => {
    setQuery(params.get('q') || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get('q')])

  useEffect(() => { void refresh() }, [])

  async function refresh() {
    setLoading(true)
    try {
      const [result, churned] = await Promise.all([
        loadOwners(),
        getChurnedCustomers().catch(() => [] as any[]),
      ])
      setOwners(result.owners)
      setChurnedIds(new Set((churned || []).map((row: any) => String(row.id))))
    } catch (error: any) {
      toast.error(error.message || 'Failed to load customers')
    } finally {
      setLoading(false)
    }
  }

  function pickView(next: CustomerView) {
    const nextParams = new URLSearchParams(params)
    if (next === 'all') nextParams.delete('view')
    else nextParams.set('view', next)
    setParams(nextParams, { replace: true })
  }

  const dups = useMemo(() => duplicateIds(owners), [owners])
  const context = useMemo(() => ({ dups, churned: churnedIds }), [dups, churnedIds])

  // Search and plan narrow everything, so the chip counts follow them.
  const searched = useMemo(() => {
    const q = query.trim().toLowerCase()
    return owners.filter(owner => {
      if (plan !== 'all' && owner.planType !== plan) return false
      if (!q) return true
      return [owner.business, owner.name, owner.phone, owner.email, owner.address].some(value => String(value || '').toLowerCase().includes(q))
    })
  }, [owners, query, plan])

  const counts = useMemo(() => countViews(searched, context), [searched, context])
  const inThisView = useMemo(() => searched.filter(owner => inView(owner, view, context)), [searched, view, context])
  const dayCounts = useMemo(() => countByDayRange(inThisView, owner => owner.joinedAt), [inThisView])
  const rows = useMemo(() => {
    const matching = inThisView.filter(owner => inDayRange(owner.joinedAt, joined))
    return orderOwners(matching, { joinedOf: owner => owner.joinedAt, expiryOf: owner => owner.expiryDate }, order)
  }, [inThisView, joined, order])
  const more = useShowMore(rows)

  // Views with nothing in them are left off, except the everyday four: an
  // empty "Possible duplicates" chip is a button that says nothing.
  const chips = VIEW_ORDER
    .filter(key => ['all', 'trial', 'paying', 'ending'].includes(key) || counts[key] > 0 || key === view)
    .map(key => ({ value: key, label: VIEW_LABELS[key], count: counts[key] }))

  function exportCsv() {
    const header = ['Business', 'Owner', 'Phone', 'Email', 'Address', 'Plan', 'Status', 'Expiry', 'Signed up', 'Last active']
    const lines = rows.map(owner => [
      owner.business, owner.name, owner.phone, owner.email, owner.address,
      planTypeLabel(owner.planType), statusLabel(owner.effectiveStatus),
      formatDate(owner.expiryDate), formatDate(owner.joinedAt), owner.lastActive ? formatDate(owner.lastActive) : 'Never',
    ])
    const csv = [header, ...lines]
      .map(line => line.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `customers-${VIEW_LABELS[view].toLowerCase().replace(/[^a-z]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  const note = VIEW_NOTES[view]

  return (
    <SAPage>
      <SAHead
        title="Customers"
        sub="Every business that signed up for Furnify, from the first day of trial to today"
        actions={
          <>
            <button type="button" className="sa-btn" onClick={exportCsv} disabled={rows.length === 0}>
              <Download size={16} /> Export CSV
            </button>
            <SARefresh onClick={refresh} busy={loading} />
          </>
        }
      />

      <SAChips label="Customer views" value={view} options={chips} onChange={pickView} />

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] flex-1">
          <label htmlFor="cu-q" className="sr-only">Search customers</label>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9ca3af]" />
          <input
            id="cu-q"
            type="search"
            className="sa-field"
            style={{ paddingLeft: 38 }}
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search business, owner, phone, email or address"
          />
        </div>
        <label htmlFor="cu-plan" className="sr-only">Plan</label>
        <select id="cu-plan" className="sa-field" style={{ width: 160 }} value={plan} onChange={event => setPlan(event.target.value as PlanFilter)}>
          <option value="all">All plans</option>
          <option value="free_trial">Free Trial</option>
          <option value="monthly">Monthly</option>
          <option value="yearly">Yearly</option>
        </select>
        <label htmlFor="cu-sort" className="sr-only">Sort</label>
        <select id="cu-sort" className="sa-field" style={{ width: 200 }} value={order} onChange={event => setOrder(event.target.value as OwnerOrder)}>
          {SORTS.map(sort => <option key={sort.value} value={sort.value}>{sort.label}</option>)}
        </select>
      </div>

      <DayRangeFilter label="Signed up" value={joined} onChange={setJoined} counts={dayCounts} />

      {note && (
        <div className="sa-note" style={{ background: '#f4f4f5', color: view === 'ending' ? '#1e40af' : '#92400e' }}>
          <Warn size={17} className="shrink-0" />
          <span>{note}</span>
        </div>
      )}

      <SACard>
        <div className="sa-table-wrap">
          <table className="sa-table" style={{ minWidth: 980 }}>
            <thead>
              <tr>
                <th>Business</th>
                <th>Plan</th>
                <th>Days left</th>
                <th>Last active</th>
                <th>Signed up</th>
                <th className="sa-right">&nbsp;</th>
              </tr>
            </thead>
            <tbody>
              {more.visible.map(owner => {
                const online = isOwnerOnline(owner.lastActive)
                const isNew = inDayRange(owner.joinedAt, 'today') || inDayRange(owner.joinedAt, 'yesterday')
                return (
                  <tr key={owner.owner_id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <SAAvatar name={owner.business} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link to={`/super-admin/customers/${owner.owner_id}`} className="font-bold text-[color:var(--sa-ink)] hover:underline">
                              {owner.business}
                            </Link>
                            {isNew && <SAPill tone="green" small>NEW</SAPill>}
                            {dups.has(owner.owner_id) && <SAPill tone="amber" small>DUPLICATE?</SAPill>}
                          </div>
                          <div className="truncate text-[12.5px] text-[color:var(--sa-muted)]">
                            {[owner.name, owner.phone, owner.address !== '-' ? owner.address : ''].filter(part => part && part !== '-').join(' · ')}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td><PlanPill planType={owner.planType} status={owner.effectiveStatus} /></td>
                    <td><DaysLeft expiry={owner.expiryDate} status={owner.effectiveStatus} /></td>
                    <td>
                      <span className={`inline-flex items-center gap-1.5 ${online ? 'font-semibold text-[#16a34a]' : 'text-[color:var(--sa-ink-2)]'}`}>
                        {online && <span className="h-2 w-2 rounded-full bg-[#16a34a]" />}
                        {owner.lastActive ? formatLastActive(owner.lastActive).replace(/^Left /, '') : 'Never'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap text-[color:var(--sa-ink-2)]">{friendlyWhen(owner.joinedAt) || formatDate(owner.joinedAt)}</td>
                    <td className="sa-right">
                      <Link to={`/super-admin/customers/${owner.owner_id}`} className="sa-btn sa-btn-sm">Open</Link>
                    </td>
                  </tr>
                )
              })}
              {!loading && rows.length === 0 && (
                <tr><td colSpan={6}><SAEmpty>No customers here</SAEmpty></td></tr>
              )}
              {loading && owners.length === 0 && (
                <tr><td colSpan={6}><SAEmpty>Loading customers...</SAEmpty></td></tr>
              )}
              <ShowMore colSpan={6} remaining={more.remaining} step={more.step} onClick={more.showMore} />
            </tbody>
          </table>
        </div>
        <div className="sa-table-foot">
          <span>Showing {more.visible.length} of {rows.length}</span>
          <span>{owners.length} businesses in total</span>
        </div>
      </SACard>
    </SAPage>
  )
}
