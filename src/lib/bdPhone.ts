// ---------------------------------------------------------------------------
// Bangladeshi mobile numbers.
//
// The same rule as hatim_Backend/src/app/shared/bdPhone.ts, which is the one
// that actually guards the database. This copy exists so the registration form
// can say what is wrong next to the field, instead of letting the owner press
// Submit and reading it back off a server error.
//
// If one of the two changes, change both: a form that accepts what the server
// refuses is a dead end, and a form that refuses what the server accepts turns
// away real customers.
// ---------------------------------------------------------------------------

export const BD_PHONE_DIGITS = 11

/**
 * The number as it should be stored: 01XXXXXXXXX, nothing else.
 * Empty string for anything that is not a Bangladeshi mobile number.
 */
export function normalizeBdPhone(value: unknown): string {
  if (typeof value !== 'string') return ''

  // Punctuation is forgiven; prose is not.
  const trimmed = value.trim()
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return ''

  let digits = trimmed.replace(/\D/g, '')

  if (digits.length === 13 && digits.startsWith('880')) digits = digits.slice(2)
  else if (digits.length === 12 && digits.startsWith('88')) digits = digits.slice(2)
  else if (digits.length === 10 && digits.startsWith('1')) digits = `0${digits}`

  return isBdMobile(digits) ? digits : ''
}

export function isBdMobile(digits: string): boolean {
  return /^01\d{9}$/.test(digits)
}

export function looksLikeBdPhone(value: unknown): boolean {
  return normalizeBdPhone(value) !== ''
}
