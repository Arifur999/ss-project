import React, { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { DownloadSimpleIcon as Download, WarningCircleIcon as Warn } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { ShowMore } from '../../../components/ShowMore'
import { useShowMore } from '../../../lib/useShowMore'
import { getSubscriptionPayments } from '../../../services/admin.services'
import { adminGetSmsPurchases } from '../../../services/sms.services'
import { formatBDT, loadOwners, type LiveOwner } from '../superAdminLive'
import { byNewest, fromPlanPayment, fromSmsPurchase, repeatedTrx, type ApprovalRow, type ApprovalState } from './approvals'
import ReviewSheet, { KindPill, StatePill, when } from './ReviewSheet'
import { SACard, SAEmpty, SAHead, SAPage, SARefresh, SASeg } from './ui'

// ---------------------------------------------------------------------------
// Approvals: every bKash payment an owner has sent, plans and SMS packs
// together, waiting ones first. Replaces the Payments page and the purchase
// list at the bottom of SMS - both still approve through the same calls.
// ---------------------------------------------------------------------------

type StateFilter = ApprovalState | 'all'
type KindFilter = 'all' | 'plan' | 'sms'

export default function SuperAdminApprovals() {
  const [params, setParams] = useSearchParams()
  const [rows, setRows] = useState<ApprovalRow[]>([])
  const [loading, setLoading] = useState(true)
  const [reviewing, setReviewing] = useState<ApprovalRow | null>(null)
  const stateParam = params.get('status')
  const state: StateFilter = stateParam === 'approved' || stateParam === 'rejected' || stateParam === 'all' ? stateParam : 'waiting'
  const kind: KindFilter = params.get('type') === 'plan' || params.get('type') === 'sms' ? (params.get('type') as KindFilter) : 'all'

  useEffect(() => { void load() }, [])

  async function load() {
    setLoading(true)
    try {
      const [payments, purchases, owners] = await Promise.all([
        getSubscriptionPayments(),
        adminGetSmsPurchases().catch(() => []),
        loadOwners().catch(() => ({ owners: [] as LiveOwner[] })),
      ])
      const ownerMap = new Map(owners.owners.map(owner => [owner.owner_id, { business: owner.business, name: owner.name, phone: owner.phone, email: owner.email }] as const))
      setRows([
        ...(payments || []).map(fromPlanPayment),
        ...(purchases || []).map(row => fromSmsPurchase(row, ownerMap)),
      ].sort(byNewest))
    } catch (error: any) {
      toast.error(error.message || 'Failed to load payments')
    } finally {
      setLoading(false)
    }
  }

  function setParam(key: string, value: string, fallback: string) {
    const next = new URLSearchParams(params)
    if (value === fallback) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  const repeated = useMemo(() => repeatedTrx(rows), [rows])
  const ofKind = rows.filter(row => kind === 'all' || row.kind === kind)
  const shown = ofKind.filter(row => state === 'all' || row.state === state)
  const more = useShowMore(shown)
  const waiting = ofKind.filter(row => row.state === 'waiting').length

  const sameTrxFor = (row: ApprovalRow) =>
    repeated.has(row.trx.trim().toUpperCase())
      ? rows.filter(other => other.key !== row.key && other.trx.trim().toUpperCase() === row.trx.trim().toUpperCase()).map(other => other.invoice)
      : []

  function exportCsv() {
    const header = ['Invoice', 'Type', 'Business', 'Owner', 'For', 'Amount', 'bKash sender', 'TrxID', 'Sent', 'Status']
    const lines = shown.map(row => [row.invoice, row.kind === 'plan' ? 'Plan' : 'SMS', row.business, row.ownerName, row.what, row.amount, row.sender, row.trx, row.at, row.rawStatus])
    const csv = [header, ...lines].map(line => line.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `approvals-${state}-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <SAPage>
      <SAHead
        title="Approvals"
        sub="Owners pay by bKash Send Money. Match the TrxID with your bKash statement, then approve."
        actions={
          <>
            <button type="button" className="sa-btn" onClick={exportCsv} disabled={shown.length === 0}>
              <Download size={16} /> Export
            </button>
            <SARefresh onClick={load} busy={loading} />
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SASeg
          label="Status"
          value={state}
          onChange={value => setParam('status', value, 'waiting')}
          options={[
            { value: 'waiting', label: `Waiting (${waiting})` },
            { value: 'approved', label: 'Approved' },
            { value: 'rejected', label: 'Rejected' },
            { value: 'all', label: 'All' },
          ]}
        />
        <SASeg
          label="Type"
          value={kind}
          onChange={value => setParam('type', value, 'all')}
          options={[
            { value: 'all', label: 'All types' },
            { value: 'plan', label: 'Plans' },
            { value: 'sms', label: 'SMS packs' },
          ]}
        />
      </div>

      <SACard>
        <div className="sa-table-wrap">
          <table className="sa-table" style={{ minWidth: 1100 }}>
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Business</th>
                <th>For</th>
                <th>Amount</th>
                <th>bKash sender</th>
                <th>TrxID</th>
                <th>Sent</th>
                <th>Status</th>
                <th className="sa-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {more.visible.map(row => {
                const twice = repeated.has(row.trx.trim().toUpperCase())
                return (
                  <tr key={row.key}>
                    <td className="whitespace-nowrap font-semibold">{row.invoice}</td>
                    <td>
                      {row.ownerId
                        ? <Link to={`/super-admin/customers/${row.ownerId}`} className="font-bold hover:underline">{row.business}</Link>
                        : <span className="font-bold">{row.business}</span>}
                      <div className="text-[12.5px] text-[color:var(--sa-muted)]">{row.ownerName}</div>
                    </td>
                    <td>
                      <KindPill kind={row.kind} />
                      <div className="mt-1 max-w-[180px] text-[12.5px] text-[color:var(--sa-muted)]">{row.what}</div>
                    </td>
                    <td className="whitespace-nowrap font-bold">{formatBDT(row.amount)}</td>
                    <td className="whitespace-nowrap">{row.sender}</td>
                    <td>
                      <span className="font-mono text-[12.5px] font-bold">{row.trx}</span>
                      {twice && (
                        <div className="mt-0.5 flex items-center gap-1 text-[12px] font-bold text-[#dc2626]">
                          <Warn size={13} /> Same TrxID used twice
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap text-[color:var(--sa-ink-2)]">{when(row.at)}</td>
                    <td><StatePill row={row} /></td>
                    <td className="sa-right">
                      <button type="button" className={row.state === 'waiting' ? 'sa-btn-dark sa-btn-sm' : 'sa-btn sa-btn-sm'} onClick={() => setReviewing(row)}>
                        {row.state === 'waiting' ? 'Review' : 'View'}
                      </button>
                    </td>
                  </tr>
                )
              })}
              {!loading && shown.length === 0 && (
                <tr><td colSpan={9}><SAEmpty>{state === 'waiting' ? 'Nothing is waiting for you. All payments are checked.' : 'No payments here'}</SAEmpty></td></tr>
              )}
              {loading && rows.length === 0 && (
                <tr><td colSpan={9}><SAEmpty>Loading payments...</SAEmpty></td></tr>
              )}
              <ShowMore colSpan={9} remaining={more.remaining} step={more.step} onClick={more.showMore} />
            </tbody>
          </table>
        </div>
      </SACard>

      {reviewing && (
        <ReviewSheet
          row={reviewing}
          sameTrx={sameTrxFor(reviewing)}
          onClose={() => setReviewing(null)}
          onDone={() => { setReviewing(null); void load() }}
        />
      )}
    </SAPage>
  )
}
