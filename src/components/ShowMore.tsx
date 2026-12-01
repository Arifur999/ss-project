import React from 'react'
import { CaretDownIcon as ChevronDown, CaretUpDownIcon as ChevronUpDown, CaretUpIcon as ChevronUp } from '@phosphor-icons/react'
import type { SortDirection } from '../lib/daysLeftSort'

/**
 * The "Show more" control under a list drawn with lib/useShowMore.
 *
 * `colSpan` set: a table row, to go inside <tbody> so the table's own markup
 * and borders are undisturbed. Without it: a plain block, for card lists.
 * Renders nothing once everything is showing.
 */
export function ShowMore({ remaining, step, onClick, colSpan }: { remaining: number; step: number; onClick: () => void; colSpan?: number }) {
  if (remaining <= 0) return null

  const next = Math.min(step, remaining)
  const button = (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
    >
      <ChevronDown size={14} />
      Show {next} more
      <span className="font-normal text-slate-400">({remaining} not shown)</span>
    </button>
  )

  if (colSpan !== undefined) {
    return (
      <tr>
        <td colSpan={colSpan} className="border-t border-slate-100 px-4 py-3 text-center">{button}</td>
      </tr>
    )
  }
  return <div className="px-4 py-3 text-center">{button}</div>
}

/**
 * A column heading that sorts: click to flip between fewest-first and
 * most-first. The arrow shows which way it is going now.
 */
export function SortHeading({ label, direction, onToggle, align = 'left', active = true }: { label: string; direction: SortDirection; onToggle: () => void; align?: 'left' | 'right' | 'center'; /** False when the table is sorted by something else: the arrow is then a neutral up-down. */ active?: boolean }) {
  const title = !active
    ? 'Click to sort by days left'
    : direction === 'asc' ? 'Fewest days first - click for most days first' : 'Most days first - click for fewest days first'
  return (
    <button
      type="button"
      onClick={onToggle}
      title={title}
      className={`inline-flex items-center gap-1 font-[inherit] uppercase tracking-[inherit] hover:opacity-80 ${align === 'right' ? 'flex-row-reverse' : ''}`}
    >
      {label}
      {!active
        ? <ChevronUpDown size={12} weight="bold" className="opacity-50" />
        : direction === 'asc' ? <ChevronUp size={12} weight="bold" /> : <ChevronDown size={12} weight="bold" />}
    </button>
  )
}
