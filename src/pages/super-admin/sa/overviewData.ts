// ---------------------------------------------------------------------------
// The figures on the Overview, worked out from data the admin already loads:
// the owners list and the payments. Pure, so the counting is tested rather
// than eyeballed on a chart.
// ---------------------------------------------------------------------------

export type Period = 'today' | 'week' | 'month30' | 'month'

export const PERIOD_LABELS: Record<Period, string> = {
  today: 'Today',
  week: '7 days',
  month30: '30 days',
  month: 'This month',
}

const DAY = 86_400_000
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())

/** The window a period covers, and the window just before it of the same length. */
export function periodWindow(period: Period, now: Date = new Date()): { from: Date; to: Date; prevFrom: Date } {
  const today = startOfDay(now)
  const to = new Date(today.getTime() + DAY)
  let from: Date
  if (period === 'today') from = today
  else if (period === 'week') from = new Date(today.getTime() - 6 * DAY)
  else if (period === 'month30') from = new Date(today.getTime() - 29 * DAY)
  else from = new Date(today.getFullYear(), today.getMonth(), 1)
  const length = to.getTime() - from.getTime()
  return { from, to, prevFrom: new Date(from.getTime() - length) }
}

const timeOf = (value: string | null | undefined) => {
  if (!value) return NaN
  return new Date(value).getTime()
}

/** How many dates fall in [from, to). */
export function countBetween(dates: Array<string | null | undefined>, from: Date, to: Date): number {
  const a = from.getTime()
  const b = to.getTime()
  return dates.reduce((sum, value) => {
    const at = timeOf(value)
    return Number.isFinite(at) && at >= a && at < b ? sum + 1 : sum
  }, 0)
}

export type DayBar = { key: string; label: string; signups: number; paid: number }

/** One bar per calendar day for the last `days` days, oldest first. */
export function dailyBars(signups: Array<string | null | undefined>, paid: Array<string | null | undefined>, days: number, now: Date = new Date()): DayBar[] {
  const today = startOfDay(now)
  const bars: DayBar[] = []
  for (let i = days - 1; i >= 0; i -= 1) {
    const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1)
    bars.push({
      key: from.toISOString(),
      label: String(from.getDate()),
      signups: countBetween(signups, from, to),
      paid: countBetween(paid, from, to),
    })
  }
  return bars
}

/** "+6" / "-2" / "0" - the change against the period before. */
export function delta(now: number, before: number): string {
  const change = now - before
  return change > 0 ? `+${change}` : String(change)
}

/** A greeting for the hour. */
export function greeting(now: Date = new Date()): string {
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}
