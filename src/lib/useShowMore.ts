import { useCallback, useEffect, useState } from 'react'

/**
 * Shows a list a few rows at a time, with a button for the next few.
 *
 * For the super admin's tables: they open on the first ten rows instead of
 * the whole history, and "Show more" brings ten more. Everything is still
 * loaded - totals, counts and searches read the full list exactly as before -
 * only how many rows are drawn changes, so no figure on the page can move.
 *
 * The count starts again when the list's length changes (a search, a filter,
 * a refresh), so narrowing to three rows and widening again does not come
 * back showing two hundred. Keyed on the length rather than the array, since
 * most of these pages build the filtered list afresh on every render.
 *
 * (lib/useProgressiveRows is the scrolling cousin of this, used by the long
 * in-app tables. Here the owner asked for a button.)
 */
export function useShowMore<T>(rows: T[], step = 10) {
  const [count, setCount] = useState(step)

  useEffect(() => {
    setCount(step)
  }, [rows.length, step])

  const visible = rows.length <= count ? rows : rows.slice(0, count)
  const remaining = Math.max(0, rows.length - count)
  const showMore = useCallback(() => setCount(current => current + step), [step])

  return { visible, remaining, hasMore: remaining > 0, showMore, step }
}
