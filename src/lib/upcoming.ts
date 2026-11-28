// ---------------------------------------------------------------------------
// Pages that are built but not open yet.
//
// One list, read by two places that would otherwise disagree: the sidebar,
// which marks the entry, and the router, which serves the notice instead of
// the page. A menu item that still opens its page after being marked "soon"
// is worse than no mark at all.
//
// The pages themselves are untouched. Opening one again is a line removed
// from here, not a page rebuilt.
// ---------------------------------------------------------------------------

export const UPCOMING_ROUTES: readonly string[] = [
  '/damage',
  '/damage/dashboard',
  '/damage/entries',
  '/damage/receive',
  '/damage/transactions',
]

const SET = new Set(UPCOMING_ROUTES)

/** Whether this path is closed for now. */
export function isUpcoming(path: string): boolean {
  return SET.has(String(path || ''))
}
