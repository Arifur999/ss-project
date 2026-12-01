// ---------------------------------------------------------------------------
// "Which of these came today, and which yesterday?"
//
// The filter on the super admin's lists. Days are the calendar days of whoever
// is looking - midnight to midnight on their own clock - because that is what
// "today" means to them; a rolling last-24-hours would put yesterday evening's
// sign-ups under today.
// ---------------------------------------------------------------------------

export type DayRange = 'all' | 'today' | 'yesterday' | 'last7' | 'month'

export const DAY_RANGE_LABELS: Record<DayRange, string> = {
  all: 'All time',
  today: 'Today',
  yesterday: 'Yesterday',
  last7: 'Last 7 days',
  month: 'This month',
}

export const DAY_RANGES = Object.keys(DAY_RANGE_LABELS) as DayRange[]

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())

/** The first instant of the range and the first instant after it, or null for "all time". */
export function dayRangeBounds(range: DayRange, now: Date = new Date()): { from: Date; to: Date } | null {
  if (range === 'all') return null
  const today = startOfDay(now)
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)

  if (range === 'today') return { from: today, to: tomorrow }
  if (range === 'yesterday') return { from: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1), to: today }
  // Today and the six days before it: seven calendar days.
  if (range === 'last7') return { from: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6), to: tomorrow }
  return { from: new Date(today.getFullYear(), today.getMonth(), 1), to: tomorrow }
}

/**
 * Whether a date falls in the range.
 *
 * A row with no readable date is kept under "all time" and left out of every
 * dated range: it cannot be said to have come today.
 */
export function inDayRange(value: string | Date | null | undefined, range: DayRange, now: Date = new Date()): boolean {
  const bounds = dayRangeBounds(range, now)
  if (!bounds) return true
  if (!value) return false
  const at = new Date(value).getTime()
  if (!Number.isFinite(at)) return false
  return at >= bounds.from.getTime() && at < bounds.to.getTime()
}
