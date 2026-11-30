import { describe, expect, it } from 'vitest'
import { identifierValue, parseLoginIdentifier } from './loginIdentifier'

describe('parseLoginIdentifier', () => {
  it('reads a phone number however it was typed', () => {
    for (const typed of ['01712345678', ' 01712-345678 ', '+8801712345678', '8801712345678', '1712345678']) {
      expect(parseLoginIdentifier(typed), typed).toEqual({ kind: 'phone', phone: '01712345678' })
    }
  })

  it('reads an email address, lower-cased', () => {
    expect(parseLoginIdentifier('  Karim@Example.COM ')).toEqual({ kind: 'email', email: 'karim@example.com' })
  })

  // Stripped to its digits, 01712345678@gmail.com would be looked up as a
  // phone number - somebody else's account.
  it('never reads an email address as a phone number', () => {
    expect(parseLoginIdentifier('01712345678@gmail.com')).toEqual({ kind: 'email', email: '01712345678@gmail.com' })
  })

  it('refuses what is neither', () => {
    for (const typed of ['', '   ', 'karim', '0171234567', '02712345678', 'call 01712345678', 'a@b', null, undefined]) {
      expect(parseLoginIdentifier(typed), String(typed)).toBeNull()
    }
  })
})

describe('identifierValue', () => {
  it('is the stored form of whichever was typed', () => {
    expect(identifierValue({ kind: 'phone', phone: '01712345678' })).toBe('01712345678')
    expect(identifierValue({ kind: 'email', email: 'a@b.co' })).toBe('a@b.co')
  })
})
