import React from 'react'
import { CalendarBlankIcon as Calendar, SortAscendingIcon as SortIcon } from '@phosphor-icons/react'
import { DAY_RANGES, DAY_RANGE_LABELS, inDayRange, type DayRange } from '../lib/dayRange'

/**
 * The "today / yesterday / last 7 days / this month" filter above a list.
 *
 * Buttons rather than a dropdown, each carrying how many rows it holds: the
 * count is usually the whole answer ("Today 3, Yesterday 11"), and a dropdown
 * hid both the choices and the numbers behind a click. A range with nothing
 * in it stays visible but faint, so an empty "Today" reads as "nobody yet"
 * rather than as a missing button.
 *
 * `label` names the date being filtered - "Registered", "Paid" - since a list
 * has more than one date in it. `counts` is optional: without it the buttons
 * carry only their names.
 */
export default function DayRangeFilter({
  label,
  value,
  onChange,
  counts,
}: {
  label: string
  value: DayRange
  onChange: (value: DayRange) => void
  counts?: Record<DayRange, number>
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${label} - date filter`}>
      <span className="mr-1 inline-flex items-center gap-1.5 whitespace-nowrap text-sm font-medium text-slate-600">
        <Calendar size={15} className="text-slate-400" />
        {label}
      </span>
      {DAY_RANGES.map(range => {
        const active = value === range
        const count = counts?.[range]
        const empty = count === 0 && !active
        return (
          <button
            key={range}
            type="button"
            onClick={() => onChange(range)}
            aria-pressed={active}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
              active
                ? 'bg-slate-900 text-white'
                : empty
                  ? 'bg-slate-50 text-slate-400 hover:bg-slate-100'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {DAY_RANGE_LABELS[range]}
            {count !== undefined && (
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none ${active ? 'bg-white/20 text-white' : 'bg-white text-slate-600'}`}>
                {count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

/** "Sort: Newest first" - a labelled dropdown for the order of a list. */
export function SortSelect<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: string }>
}) {
  return (
    <label className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white pl-3 text-sm text-slate-600">
      <SortIcon size={15} className="shrink-0 text-slate-400" />
      <span className="whitespace-nowrap font-medium">Sort</span>
      <select
        value={value}
        onChange={event => onChange(event.target.value as T)}
        className="cursor-pointer rounded-xl bg-transparent py-2 pr-2 font-semibold text-slate-900 outline-none"
        aria-label="Sort order"
      >
        {options.map(option => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  )
}

/**
 * A small "NEW" mark beside whoever registered today, so today's sign-ups
 * stand out in a table without filtering for them. Renders nothing for
 * anybody else.
 */
export function NewBadge({ joinedAt }: { joinedAt: string | Date | null | undefined }) {
  if (!inDayRange(joinedAt, 'today')) return null
  return (
    <span className="ml-1.5 inline-block rounded-full bg-brand-green px-1.5 py-0.5 align-middle text-[9px] font-bold uppercase leading-none tracking-wide text-white">
      New
    </span>
  )
}
