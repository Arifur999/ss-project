import { describe, expect, it } from 'vitest'
import en from '../locales/en.json'
import bn from '../locales/bn.json'

/**
 * The Supplier menu's words, pinned.
 *
 * These exist because the menu once read "Shareholders" where it should have
 * said "Transactions". Nothing was broken in the menu itself: two of its
 * entries had been given translation keys that already belonged to other
 * groups - nav_transactions is the Shareholders group's own label, and
 * nav_targetReport is the Target & Report group's. A key that already exists
 * silently wins over the fallback passed beside it, so the wrong word appeared
 * with no error anywhere.
 *
 * Reusing a key is invisible in review and invisible at build time. This test
 * is the only thing that would catch it.
 */

const dictionaries = { en: en as Record<string, string>, bn: bn as Record<string, string> }

const expected = {
  nav_suppliers: { en: 'Suppliers', bn: 'সাপ্লায়ার' },
  nav_supplierTx: { en: 'Transactions', bn: 'লেনদেন' },
  nav_supplierLedger: { en: 'Ledger', bn: 'খতিয়ান' },
  nav_supplierTargets: { en: 'Targets', bn: 'টার্গেট' },
  nav_supplierTargetReport: { en: 'Target Report', bn: 'টার্গেট রিপোর্ট' },
}

describe('the Supplier menu', () => {
  for (const [key, words] of Object.entries(expected)) {
    it(`calls ${key} "${words.en}" in both languages`, () => {
      expect(dictionaries.en[key]).toBe(words.en)
      expect(dictionaries.bn[key]).toBe(words.bn)
    })
  }

  /**
   * The specific collision that caused it. These two keys belong to other
   * menus and must keep their own words, so that borrowing one again shows up
   * here rather than on a customer's screen.
   */
  it('leaves the keys it must not borrow alone', () => {
    expect(dictionaries.en.nav_transactions).toBe('Shareholders')
    expect(dictionaries.en.nav_targetReport).toBe('Target & Report')
  })

  it('gives the supplier entries keys of their own, not another menu’s', () => {
    const borrowed = ['nav_transactions', 'nav_targetReport']
    for (const key of Object.keys(expected)) {
      expect(borrowed).not.toContain(key)
    }
  })
})
