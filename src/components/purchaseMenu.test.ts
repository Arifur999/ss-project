import { describe, expect, it } from 'vitest'
import en from '../locales/en.json'
import bn from '../locales/bn.json'

/**
 * The Purchase menu's words, pinned.
 *
 * The same guard the Supplier menu has, for the same reason: t(key, fallback)
 * returns an EXISTING key's value and ignores the fallback, so reusing a key
 * that belongs somewhere else puts the wrong word on screen with no error at
 * build time and none at runtime. That is how this menu once read
 * "Shareholders".
 *
 * nav_purchase is the group's own word and is used elsewhere. Renaming the
 * first entry to "New Purchase" therefore had to be a new key, nav_newPurchase,
 * or the group heading would have been renamed with it.
 */

const dictionaries = { en: en as Record<string, string>, bn: bn as Record<string, string> }

const expected = {
  nav_newPurchase: { en: 'New Purchase', bn: 'নতুন ক্রয়' },
  nav_pendingProducts: { en: 'Pending Products', bn: 'বাকি পণ্য' },
  nav_receiveLedger: { en: 'Receive Ledger', bn: 'গ্রহণ লেজার' },
}

/**
 * Draft Purchase and Invoice Ledger have no dictionary entry at all and show
 * their English fallback in both languages. That predates this work and is
 * left alone deliberately - but it is recorded here, because the day somebody
 * adds those keys this test should be the place they look.
 */
const stillOnTheirFallback = ['nav_draftPurchase', 'nav_invoiceLedger']

describe('the Purchase menu', () => {
  for (const [key, words] of Object.entries(expected)) {
    it(`calls ${key} "${words.en}" in both languages`, () => {
      expect(dictionaries.en[key]).toBe(words.en)
      expect(dictionaries.bn[key]).toBe(words.bn)
    })
  }

  it('leaves the group’s own key alone', () => {
    // If this ever becomes "New Purchase", the whole Purchase group in the
    // sidebar has been renamed by accident.
    expect(dictionaries.en.nav_purchase).toBe('Purchase')
  })

  it('records which entries still show English in Bangla', () => {
    for (const key of stillOnTheirFallback) {
      expect(dictionaries.bn[key]).toBeUndefined()
    }
  })

  it('gives the two new pages keys of their own', () => {
    const borrowed = ['nav_purchase', 'nav_productReceived', 'nav_productHistory']
    for (const key of Object.keys(expected)) {
      expect(borrowed).not.toContain(key)
    }
  })
})
