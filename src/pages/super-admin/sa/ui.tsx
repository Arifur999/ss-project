import React from 'react'
import { ArrowsClockwiseIcon as Refresh } from '@phosphor-icons/react'

// ---------------------------------------------------------------------------
// The pieces the super admin design is built from. Styles live in sa.css; these
// only put the right class on the right element, so every page draws the same
// title, card, tab and pill the same way.
// ---------------------------------------------------------------------------

export function SAPage({ children }: { children: React.ReactNode }) {
  return <div className="sa-page">{children}</div>
}

/** Page title, one line under it, and the page's own buttons on the right. */
export function SAHead({ title, sub, actions }: { title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="sa-head">
      <div className="min-w-0">
        <h1 className="sa-h1">{title}</h1>
        {sub && <p className="sa-sub">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function SARefresh({ onClick, busy }: { onClick: () => void; busy?: boolean }) {
  return (
    <button type="button" className="sa-btn" onClick={onClick} disabled={busy}>
      <Refresh size={16} className={busy ? 'animate-spin' : ''} />
      Refresh
    </button>
  )
}

export function SACard({ children, className = '', pad = false }: { children: React.ReactNode; className?: string; pad?: boolean }) {
  return <section className={`sa-card overflow-hidden ${pad ? 'sa-card-pad' : ''} ${className}`}>{children}</section>
}

/** A card's own title row: title, a grey line under it, actions on the right. */
export function SACardHead({ title, sub, actions }: { title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="sa-card-head">
      <div className="min-w-0">
        <h2 className="sa-card-title">{title}</h2>
        {sub && <p className="sa-card-sub">{sub}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Today / 7 days / 30 days - a small set of choices that swap the view. */
export function SASeg<T extends string>({ value, options, onChange, label }: {
  value: T
  options: Array<{ value: T; label: React.ReactNode }>
  onChange: (value: T) => void
  label?: string
}) {
  return (
    <div className="sa-seg" role="tablist" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" role="tab" aria-selected={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** Packages / Purchases / Gateway - the tabs that split one page into parts. */
export function SATabs<T extends string>({ value, options, onChange, label }: {
  value: T
  options: Array<{ value: T; label: React.ReactNode; count?: number }>
  onChange: (value: T) => void
  label?: string
}) {
  return (
    <div className="sa-tabs" role="tablist" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" role="tab" aria-selected={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
          {!!option.count && <span className="sa-count">{option.count > 99 ? '99+' : option.count}</span>}
        </button>
      ))}
    </div>
  )
}

/** All 64 / On trial 41 / ... - views of one list, each with its count. */
export function SAChips<T extends string>({ value, options, onChange, label }: {
  value: T
  options: Array<{ value: T; label: React.ReactNode; count?: number }>
  onChange: (value: T) => void
  label?: string
}) {
  return (
    <div className="sa-chips" role="tablist" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" role="tab" className="sa-chip" aria-selected={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
          {option.count !== undefined && <span className="sa-chip-count">{option.count}</span>}
        </button>
      ))}
    </div>
  )
}

export type PillTone = 'gray' | 'indigo' | 'green' | 'emerald' | 'amber' | 'orange' | 'red' | 'blue' | 'dark'

export function SAPill({ tone = 'gray', small = false, children, title }: { tone?: PillTone; small?: boolean; children: React.ReactNode; title?: string }) {
  return <span title={title} className={`sa-pill sa-pill-${tone} ${small ? 'sa-pill-sm' : ''}`}>{children}</span>
}

// The design's avatars: soft tints, one per business, chosen by its name so
// a business keeps its colour from page to page.
const AVATAR_TINTS: Array<[string, string]> = [
  ['#eef2ff', '#3730a3'],
  ['#fef3c7', '#92400e'],
  ['#dcfce7', '#166534'],
  ['#fce7f3', '#9d174d'],
  ['#e0f2fe', '#075985'],
  ['#f3e8ff', '#6b21a8'],
]

export function initials(name: string) {
  const letters = String(name || '').split(/[\s&-]+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('')
  return letters.toUpperCase() || '?'
}

export function SAAvatar({ name, size = 36 }: { name: string; size?: number }) {
  let hash = 0
  for (const char of String(name || '')) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const [bg, fg] = AVATAR_TINTS[hash % AVATAR_TINTS.length]
  return (
    <span
      className="sa-avatar"
      aria-hidden="true"
      style={{ width: size, height: size, background: bg, color: fg, fontSize: size > 40 ? 16 : 13, borderRadius: size > 40 ? 16 : 999 }}
    >
      {initials(name)}
    </span>
  )
}

export function SAEmpty({ children }: { children: React.ReactNode }) {
  return <div className="sa-empty">{children}</div>
}

/** A row of a simple label/value list, as on the profile and the review sheet. */
export function SAFact({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-[13.5px]">
      <span className="shrink-0 text-[color:var(--sa-muted)]">{label}</span>
      <span className="min-w-0 text-right font-semibold text-[color:var(--sa-ink)]">{children}</span>
    </div>
  )
}

/** The small stat tile: label, an icon, the figure, and a line under it. */
export function SAStat({ label, value, icon, foot, tone }: {
  label: React.ReactNode
  value: React.ReactNode
  icon?: React.ReactNode
  foot?: React.ReactNode
  tone?: 'red'
}) {
  return (
    <div className="sa-card" style={{ padding: '16px 16px 14px' }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-semibold text-[color:var(--sa-muted)]">{label}</span>
        {icon && <span className="text-[color:var(--sa-faint)]">{icon}</span>}
      </div>
      <div className={`mt-2.5 text-[26px] font-extrabold leading-none tracking-tight ${tone === 'red' ? 'text-[#b91c1c]' : 'text-[color:var(--sa-ink)]'}`}>{value}</div>
      {foot && <div className="mt-2.5 text-[12.5px] text-[color:var(--sa-muted)]">{foot}</div>}
    </div>
  )
}

/** A thin progress bar, as in the design's funnel and table cells. */
export function SABar({ value, color = 'var(--sa-dark)', height = 8 }: { value: number; color?: string; height?: number }) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
  return (
    <span className="block w-full overflow-hidden rounded-full bg-[#f1f1f5]" style={{ height }}>
      <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
    </span>
  )
}

/**
 * The old pages' PageHeader, drawn as the design's title. Lets a page that has
 * not been rebuilt keep its own props while it takes the new look.
 */
export function SAPageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return <SAHead title={title} sub={subtitle} actions={actions} />
}
