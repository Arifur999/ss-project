// ---------------------------------------------------------------------------
// Ordering a list of accounts by how long each has left.
//
// "Fewest days first" has one trap: an account that ran out a month ago has
// the fewest days of all (-30), so a plain ascending sort fills the top of the
// table with long-dead trials and pushes the one ending tomorrow off the first
// screen. The reason anybody sorts this way is to see who needs a call before
// they lapse. So:
//
//   1. accounts still running, soonest to end first        (0, 1, 2, 9 ...)
//   2. accounts that have ended, most recently ended first (-1, -2, -30 ...)
//   3. accounts with no end date at all
//
// Reversed, it is simply the other way round - the most days left on top.
// ---------------------------------------------------------------------------

export type SortDirection = 'asc' | 'desc'

/** Whole days until `date` (negative once it has passed), or null when there is no readable date. */
export function wholeDaysLeft(date: string | Date | null | undefined, now: Date = new Date()): number | null {
  if (!date) return null
  const at = new Date(date).getTime()
  if (!Number.isFinite(at)) return null
  return Math.ceil((at - now.getTime()) / 86_400_000)
}

/** Sort key: smaller comes first in "fewest days first". */
function rank(days: number | null): [group: number, within: number] {
  if (days === null) return [2, 0]
  if (days >= 0) return [0, days]
  return [1, -days]
}

export function compareDaysLeft(a: number | null, b: number | null, direction: SortDirection = 'asc'): number {
  const [groupA, withinA] = rank(a)
  const [groupB, withinB] = rank(b)
  const order = groupA !== groupB ? groupA - groupB : withinA - withinB
  return direction === 'asc' ? order : -order
}

/**
 * A copy of `rows` ordered by days left. Stable: rows that tie keep the order
 * they arrived in, so the list does not shuffle between refreshes.
 */
export function sortByDaysLeft<T>(
  rows: T[],
  expiryOf: (row: T) => string | Date | null | undefined,
  direction: SortDirection = 'asc',
  now: Date = new Date(),
): T[] {
  return rows
    .map((row, index) => ({ row, index, days: wholeDaysLeft(expiryOf(row), now) }))
    .sort((a, b) => compareDaysLeft(a.days, b.days, direction) || a.index - b.index)
    .map(entry => entry.row)
}
