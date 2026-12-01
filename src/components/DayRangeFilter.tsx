import React from 'react'
import { CalendarBlankIcon as Calendar } from '@phosphor-icons/react'
import { DAY_RANGES, DAY_RANGE_LABELS, type DayRange } from '../lib/dayRange'

/**
 * The "today / yesterday / last 7 days / this month" filter above a list.
 *
 * `label` names the date being filtered - "Registered", "Paid" - so the
 * control reads as a sentence: "Registered: Today". A list has more than one
 * date in it, and a bare "Today" would not say which.
 */
export default function DayRangeFilter({ label, value, onChange }: { label: string; value: DayRange; onChange: (value: DayRange) => void }) {
  return (
    <label className={`inline-flex shrink-0 items-center gap-2 rounded-xl border bg-white pl-3 text-sm ${value === 'all' ? 'border-neutral-200 text-slate-600' : 'border-slate-900 text-slate-900'}`}>
      <Calendar size={15} className="shrink-0 text-slate-400" />
      <span className="whitespace-nowrap font-medium">{label}:</span>
      <select
        value={value}
        onChange={event => onChange(event.target.value as DayRange)}
        className="cursor-pointer rounded-xl bg-transparent py-2 pr-2 font-semibold outline-none"
        aria-label={`${label} - date filter`}
      >
        {DAY_RANGES.map(range => (
          <option key={range} value={range}>{DAY_RANGE_LABELS[range]}</option>
        ))}
      </select>
    </label>
  )
}
