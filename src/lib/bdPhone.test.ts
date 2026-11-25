import { describe, expect, it } from 'vitest'
import { isBdMobile, looksLikeBdPhone, normalizeBdPhone } from './bdPhone'

/**
 * These cases are the same ones the backend's bdPhone.test.ts holds, on
 * purpose. The form and the server must agree about what a phone number is:
 * a form that accepts what the server refuses is a dead end for the customer,
 * and one that refuses what the server accepts turns business away.
 */

describe('normalizeBdPhone', () => {
  it('keeps an eleven-digit number as it is', () => {
    expect(normalizeBdPhone('01712345678')).toBe('01712345678')
  })

  it('strips the punctuation people type', () => {
    expect(normalizeBdPhone('01712-345678')).toBe('01712345678')
    expect(normalizeBdPhone('017 1234 5678')).toBe('01712345678')
    expect(normalizeBdPhone('  01712345678  ')).toBe('01712345678')
  })

  it('reads the international forms as the same number', () => {
    expect(normalizeBdPhone('+8801712345678')).toBe('01712345678')
    expect(normalizeBdPhone('8801712345678')).toBe('01712345678')
  })

  it('puts back a leading zero a spreadsheet ate', () => {
    expect(normalizeBdPhone('1712345678')).toBe('01712345678')
  })

  /** The reported bug: ten digits registered an account. */
  it('refuses ten digits', () => {
    expect(normalizeBdPhone('0171234567')).toBe('')
  })

  it('refuses twelve digits and numbers not starting 01', () => {
    expect(normalizeBdPhone('017123456789')).toBe('')
    expect(normalizeBdPhone('02712345678')).toBe('')
  })

  it('refuses emptiness, prose and things that are not text', () => {
    for (const value of ['', '   ', 'phone', 'call 01712345678 after six', null, undefined, 1712345678]) {
      expect(normalizeBdPhone(value as unknown)).toBe('')
    }
  })
})

describe('isBdMobile', () => {
  it('is true only for eleven bare digits starting 01', () => {
    expect(isBdMobile('01712345678')).toBe(true)
    expect(isBdMobile('0171234567')).toBe(false)
    expect(isBdMobile('01712-345678')).toBe(false)
  })
})

describe('looksLikeBdPhone', () => {
  it('accepts what a person would type and refuses what they would not', () => {
    expect(looksLikeBdPhone('+880 1712-345678')).toBe(true)
    expect(looksLikeBdPhone('0171234567')).toBe(false)
  })
})
