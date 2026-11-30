import { describe, expect, it } from 'vitest'
import { authMessage } from './authMessages'

describe('authMessage', () => {
  it('leaves English alone', () => {
    expect(authMessage('Wrong code. 4 attempts left.', 'en')).toBe('Wrong code. 4 attempts left.')
  })

  it('translates a wrong code and keeps the count, in Bangla numerals', () => {
    expect(authMessage('Wrong code. 4 attempts left.', 'bn')).toBe('কোডটি ভুল। আর ৪ বার চেষ্টা করতে পারবেন।')
    expect(authMessage('Wrong code. 1 attempt left.', 'bn')).toContain('১ বার')
  })

  it('translates the wait before another code', () => {
    expect(authMessage('Please wait 42 seconds before requesting a new code', 'bn')).toBe('৪২ সেকেন্ড পর আবার কোড চাইতে পারবেন।')
  })

  // The exact strings the server sends, so a reworded one fails here rather
  // than turning up untranslated on the sign-in page.
  it('knows every message the sign-in routes send', () => {
    const sent = [
      'Wrong phone number, email or password',
      'No account uses this phone number. Please check the number, or register.',
      'This email is not registered. Please use the email you signed up with.',
      'An account already uses this phone number. Please sign in instead.',
      'An account with this email already exists',
      'This code has expired. Please request a new one.',
      'Too many wrong attempts. Please request a new code.',
      'No verification code found. Please request a new one.',
      'Wrong code. Please request a new one.',
      'Too many codes were requested for this number. Please try again later, or sign in with your password.',
      'We could not send the code right now. Please try again in a moment, or sign in with your password.',
      'Too many requests for a code. Please wait a few minutes and try again.',
      'Too many attempts. Please wait a few minutes and try again.',
      'This account was never confirmed. Please register again.',
      'Your account has been deactivated. Please contact your owner or administrator.',
      'Please enter a valid phone number or email address',
      'Wrong password',
      'Another account already signs in with this phone number.',
      'This is already your sign-in number.',
      'A reset code has been sent to your phone number.',
      'A reset code has been sent to your email.',
      'Password reset successfully. Please sign in with your new password.',
    ]
    for (const message of sent) {
      const shown = authMessage(message, 'bn')
      expect(shown, message).not.toBe(message)
      expect(/[ঀ-৿]/.test(shown), message).toBe(true)
    }
  })

  it('shows a message nobody has translated as it was sent', () => {
    expect(authMessage('Something brand new happened', 'bn')).toBe('Something brand new happened')
  })

  it('uses the fallback when there is no message at all', () => {
    expect(authMessage('', 'bn', 'ত্রুটি')).toBe('ত্রুটি')
    expect(authMessage(undefined, 'en', 'Failed')).toBe('Failed')
  })
})
