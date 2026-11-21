// ---------------------------------------------------------------------------
// Telling Meta that something happened, without letting it break the app.
//
// The pixel is loaded from index.html and is absent far more often than one
// might expect: on localhost, behind an ad blocker, on a slow connection
// before the script has arrived, and any time Meta's CDN is unreachable. None
// of those is a reason for a signup to fail, so every call through here is
// best-effort and silent.
// ---------------------------------------------------------------------------

type Fbq = ((action: string, event: string, params?: Record<string, unknown>) => void) & {
  queue?: unknown[]
}

/**
 * The pixel, if the page managed to load it.
 *
 * Read off globalThis rather than window: in a browser they are the same
 * object, and this way the module can be tested without a DOM.
 */
function pixel(): Fbq | null {
  const fn = (globalThis as unknown as { fbq?: Fbq }).fbq
  return typeof fn === 'function' ? fn : null
}

/**
 * Report a standard Meta event.
 *
 * Returns whether it actually went anywhere, which is what the tests check -
 * there is no other way to see from the outside whether a call landed.
 */
export function trackPixel(event: string, params?: Record<string, unknown>): boolean {
  const fbq = pixel()
  if (!fbq) return false
  try {
    fbq('track', event, params)
    return true
  } catch {
    // An exception from an analytics script is never worth showing someone who
    // was trying to open an account.
    return false
  }
}

/**
 * Fired once when an account has really been created.
 *
 * "Really" matters: where the signup sends a code to the owner's email, the
 * account is not usable until that code is typed, and a would-be signup that
 * never verifies is not a registration. So this is called at the point each
 * path actually finishes, not when the form is submitted.
 */
export function trackCompleteRegistration(): boolean {
  return trackPixel('CompleteRegistration')
}
