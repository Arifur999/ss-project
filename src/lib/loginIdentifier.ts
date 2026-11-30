import { normalizeBdPhone } from './bdPhone'

// ---------------------------------------------------------------------------
// What somebody typed into "phone number or email" on the sign-in pages.
//
// The mirror of hatim_Backend/src/app/shared/loginIdentifier.ts. The server is
// the one that decides; this copy exists so the page can say "that is not a
// phone number" beside the field instead of after a round trip.
// ---------------------------------------------------------------------------

export type LoginIdentifier =
  | { kind: 'phone'; phone: string }
  | { kind: 'email'; email: string }

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function parseLoginIdentifier(raw: unknown): LoginIdentifier | null {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (!value) return null

  // An address first: "@" cannot appear in a phone number, so one made of
  // digits is never read as somebody else's number.
  if (value.includes('@')) {
    return EMAIL_SHAPE.test(value) ? { kind: 'email', email: value.toLowerCase() } : null
  }

  const phone = normalizeBdPhone(value)
  return phone ? { kind: 'phone', phone } : null
}

/** The value to send to the server for an identifier: the stored form of each kind. */
export function identifierValue(identifier: LoginIdentifier): string {
  return identifier.kind === 'phone' ? identifier.phone : identifier.email
}
