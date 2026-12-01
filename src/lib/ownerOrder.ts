import { sortByDaysLeft } from './daysLeftSort'

// ---------------------------------------------------------------------------
// The order of the super admin's owner tables.
//
// Newest first by default. What the person running the platform opens these
// pages for, most days, is "who signed up since I last looked" - and with any
// other order a sign-up from ten minutes ago lands somewhere in the middle of
// fifty rows. Sorting by days left is one choice away for the day the question
// is "who is about to run out".
// ---------------------------------------------------------------------------

export type OwnerOrder = 'newest' | 'oldest' | 'endingSoon' | 'mostDaysLeft'

export const OWNER_ORDER_LABELS: Record<OwnerOrder, string> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  endingSoon: 'Fewest days left',
  mostDaysLeft: 'Most days left',
}

export const OWNER_ORDERS = Object.keys(OWNER_ORDER_LABELS) as OwnerOrder[]

const timeOf = (value: string | Date | null | undefined): number | null => {
  if (!value) return null
  const at = new Date(value).getTime()
  return Number.isFinite(at) ? at : null
}

/**
 * A copy of `rows` in the chosen order. Stable, and a row with no readable
 * registration date goes to the end whichever way the dates run - it is
 * neither the newest nor the oldest, it is unknown.
 */
export function orderOwners<T>(
  rows: T[],
  dates: { joinedOf: (row: T) => string | Date | null | undefined; expiryOf: (row: T) => string | Date | null | undefined },
  order: OwnerOrder,
  now: Date = new Date(),
): T[] {
  if (order === 'endingSoon') return sortByDaysLeft(rows, dates.expiryOf, 'asc', now)
  if (order === 'mostDaysLeft') return sortByDaysLeft(rows, dates.expiryOf, 'desc', now)

  const direction = order === 'newest' ? -1 : 1
  return rows
    .map((row, index) => ({ row, index, at: timeOf(dates.joinedOf(row)) }))
    .sort((a, b) => {
      if (a.at === null && b.at === null) return a.index - b.index
      if (a.at === null) return 1
      if (b.at === null) return -1
      return (a.at - b.at) * direction || a.index - b.index
    })
    .map(entry => entry.row)
}
