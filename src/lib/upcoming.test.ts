import { describe, expect, it } from 'vitest'
import APP from '../App.tsx?raw'
import LAYOUT from '../components/Layout.tsx?raw'
import { UPCOMING_ROUTES, isUpcoming } from './upcoming'

/**
 * A page marked "coming soon" in the menu that still opens when clicked is
 * worse than no mark at all: the owner is told it is not ready and then shown
 * it anyway. So the list is checked against the router that serves it.
 */

describe('isUpcoming', () => {
  it('knows the closed paths', () => {
    expect(isUpcoming('/damage/entries')).toBe(true)
    expect(isUpcoming('/damage')).toBe(true)
  })

  it('leaves every other page open', () => {
    expect(isUpcoming('/sales')).toBe(false)
    expect(isUpcoming('/purchase/pending-products')).toBe(false)
    expect(isUpcoming('')).toBe(false)
    expect(isUpcoming('/damage/entries/')).toBe(false)
  })
})

describe('the router agrees with the list', () => {
  it('serves the notice for every closed path, and the page for none of them', () => {
    for (const path of UPCOMING_ROUTES) {
      const route = new RegExp(`<Route path="${path}" element=\\{<(\\w+)[^>]*/>\\}`)
      const match = APP.match(route)
      if (!match) continue
      // A redirect is allowed: "/damage" sends the reader to its dashboard,
      // which is in this same list and serves the notice itself.
      if (match[1] === 'Navigate') continue
      expect(match[1], `${path} is marked upcoming but still routes to ${match[1]}`).toBe('ComingSoon')
    }
  })
})

describe('the sidebar agrees with the list', () => {
  it('still offers the closed pages, so they can be seen to be coming', () => {
    // Hiding them would read as the feature having been taken away.
    for (const path of UPCOMING_ROUTES) {
      if (path === '/damage') continue
      expect(LAYOUT.includes(`path: '${path}'`), `${path} has left the sidebar`).toBe(true)
    }
  })
})
