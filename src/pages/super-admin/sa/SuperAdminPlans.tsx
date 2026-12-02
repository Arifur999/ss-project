import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CrownSimpleIcon as Crown, FloppyDiskIcon as Save, SparkleIcon as Sparkle, StarIcon as Star } from '@phosphor-icons/react'
import { formatBDT, loadOwners, type LiveOwner } from '../superAdminLive'
import { duplicateIds, inView } from './customerViews'
import { usePlatformSettings } from './usePlatformSettings'
import { SACard, SACardHead, SAEmpty, SAHead, SAPage, SAPill } from './ui'

// ---------------------------------------------------------------------------
// Plans & Pricing: the three plans an owner can be on, what each costs, and
// how many owners are on each today. The prices were fields on the Settings
// page; they are the same fields, saved the same way.
// ---------------------------------------------------------------------------

export default function SuperAdminPlans() {
  const { settings, loading, saving, update, save } = usePlatformSettings()
  const [owners, setOwners] = useState<LiveOwner[]>([])

  useEffect(() => {
    loadOwners().then(result => setOwners(result.owners)).catch(() => setOwners([]))
  }, [])

  const context = useMemo(() => ({ dups: duplicateIds(owners), churned: new Set<string>() }), [owners])
  const onTrial = owners.filter(owner => inView(owner, 'trial', context)).length
  const onMonthly = owners.filter(owner => owner.planType === 'monthly' && inView(owner, 'paying', context)).length
  const onYearly = owners.filter(owner => owner.planType === 'yearly' && inView(owner, 'paying', context)).length

  if (loading || !settings) {
    return <SAPage><SAHead title="Plans & Pricing" sub="What owners pay, and how many are on each plan" /><SACard pad><SAEmpty>Loading plans...</SAEmpty></SACard></SAPage>
  }

  const monthly = Number(settings.monthly_price) || 0
  const yearly = Number(settings.yearly_price) || 0
  const original = Number(settings.yearly_original_price) || 0
  const saving12 = monthly * 12 - yearly
  const showsDiscount = original > yearly

  return (
    <SAPage>
      <SAHead
        title="Plans & Pricing"
        sub="What owners pay, and how many are on each plan"
        actions={
          <button type="button" className="sa-btn-dark" onClick={() => save('Prices saved')} disabled={saving}>
            <Save size={16} /> {saving ? 'Saving...' : 'Save prices'}
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <PlanCard
          icon={<Sparkle size={20} />}
          name="Free trial"
          price="৳0"
          period="14 days"
          users={onTrial}
          usersLabel="on trial now"
          note="Starts by itself the moment an owner registers. Nothing to set here."
          link="/super-admin/customers?view=trial"
        />
        <PlanCard
          icon={<Star size={20} />}
          name="Monthly"
          price={formatBDT(monthly)}
          period="per month"
          users={onMonthly}
          usersLabel="paying monthly"
          link="/super-admin/customers?view=paying"
        >
          <label className="block">
            <span className="sa-label">Monthly price (৳)</span>
            <input type="number" min={0} className="sa-field" value={settings.monthly_price} onChange={event => update('monthly_price', Number(event.target.value))} />
          </label>
          <p className="mt-1.5 text-[12px] text-[color:var(--sa-muted)]">Charged when an owner picks the Monthly plan.</p>
        </PlanCard>
        <PlanCard
          icon={<Crown size={20} />}
          name="Yearly"
          price={formatBDT(yearly)}
          period="per year"
          users={onYearly}
          usersLabel="paying yearly"
          badge={saving12 > 0 ? `Saves ${formatBDT(saving12)}` : undefined}
          link="/super-admin/customers?view=paying"
        >
          <label className="block">
            <span className="sa-label">Yearly price (৳)</span>
            <input type="number" min={0} className="sa-field" value={settings.yearly_price} onChange={event => update('yearly_price', Number(event.target.value))} />
          </label>
          <p className="mt-1.5 text-[12px] text-[color:var(--sa-muted)]">What the owner actually pays.</p>
          <label className="mt-3 block">
            <span className="sa-label">Price shown crossed out (৳)</span>
            <input type="number" min={0} className="sa-field" value={settings.yearly_original_price} onChange={event => update('yearly_original_price', Number(event.target.value))} />
          </label>
          <p className="mt-1.5 text-[12px] text-[color:var(--sa-muted)]">
            Marketing only. Shown struck through beside the real price. {showsDiscount ? '' : 'It must be higher than the yearly price, or it is not shown.'}
          </p>
        </PlanCard>
      </div>

      <SACard>
        <SACardHead title="How owners see it" sub="The yearly price on their plan page, as the numbers above stand" />
        <div className="px-5 pb-5">
          <div className="inline-flex items-baseline gap-2.5 rounded-[14px] border px-5 py-4" style={{ borderColor: 'var(--sa-line)' }}>
            <span className="text-[28px] font-extrabold text-[color:var(--sa-ink)]">{formatBDT(yearly)}</span>
            {showsDiscount && <span className="text-[16px] font-semibold text-[color:var(--sa-faint)] line-through">{formatBDT(original)}</span>}
            <span className="text-[13px] text-[color:var(--sa-muted)]">/ year</span>
          </div>
        </div>
      </SACard>
    </SAPage>
  )
}

function PlanCard({ icon, name, price, period, users, usersLabel, note, badge, link, children }: {
  icon: React.ReactNode
  name: string
  price: string
  period: string
  users: number
  usersLabel: string
  note?: string
  badge?: string
  link: string
  children?: React.ReactNode
}) {
  return (
    <SACard>
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between">
          <span className="flex h-10 w-10 items-center justify-center rounded-[12px] bg-[#f4f4f5] text-[color:var(--sa-ink)]">{icon}</span>
          {badge && <SAPill tone="green">{badge}</SAPill>}
        </div>
        <div>
          <p className="text-[15px] font-bold text-[color:var(--sa-ink)]">{name}</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <span className="text-[30px] font-extrabold leading-none text-[color:var(--sa-ink)]">{price}</span>
            <span className="text-[13px] text-[color:var(--sa-muted)]">{period}</span>
          </p>
        </div>
        <Link to={link} className="flex items-center justify-between rounded-[12px] bg-[#f8f8fa] px-3.5 py-2.5 text-[13px] hover:bg-[#f1f1f5]">
          <span className="text-[color:var(--sa-muted)]">{usersLabel}</span>
          <b className="text-[color:var(--sa-ink)]">{users}</b>
        </Link>
        {note && <p className="text-[12.5px] text-[color:var(--sa-muted)]">{note}</p>}
        {children && <div className="border-t pt-4" style={{ borderColor: '#f0f0f4' }}>{children}</div>}
      </div>
    </SACard>
  )
}
