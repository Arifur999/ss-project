import React, { useEffect, useRef, useState } from 'react'
import { EnvelopeSimpleOpenIcon as MailCheck, DeviceMobileIcon as PhoneCheck, ArrowCounterClockwiseIcon as RotateCcw } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { useLang } from '../context/LanguageContext'
import { authMessage } from '../lib/authMessages'

// ---------------------------------------------------------------------------
// The six-box code form.
//
// Shown inside the sign-in and registration card once the server has sent a
// code - by SMS normally, by email when the text could not go. It knows
// nothing about which call checks the code: the page hands it `onSubmit` and
// `onResend`, because a code typed after a password is checked together with
// that password and one typed on its own is not (see
// hatim_Backend/src/app/shared/loginFlow.ts for why those differ).
//
// The one clock on screen counts down to when another code may be asked for,
// and its label says exactly that. The code's own lifetime is deliberately not
// shown: a second countdown beside the first only invited the two to be
// confused, and the server is the authority on whether a code still works.
// ---------------------------------------------------------------------------

const DEFAULT_COOLDOWN_SECONDS = 60
const OTP_LENGTH = 6
const EMPTY_DIGITS = Array(OTP_LENGTH).fill('')

export interface OtpResendResult {
  error?: Error | null
  /** Seconds until the next resend, when the server said. */
  waitSeconds?: number
}

interface OtpVerifyFormProps {
  /** Where the code went, already masked by the server. */
  target: string
  channel: 'sms' | 'email'
  /** Seconds left before a resend is allowed, as the server reported it. */
  initialWait?: number
  /** Check the code. Resolve null on success - the page navigates - or the error. */
  onSubmit: (code: string) => Promise<Error | null>
  onResend: () => Promise<OtpResendResult>
  onBack?: () => void
  backLabel?: string
  /** One line under the title saying why a code is being asked for. */
  note?: string
  /** Extra actions under the form - "send it to my email instead". */
  footer?: React.ReactNode
}

export default function OtpVerifyForm({ target, channel, initialWait, onSubmit, onResend, onBack, backLabel, note, footer }: OtpVerifyFormProps) {
  const { lang } = useLang()
  // One digit per box instead of a single free-text field - lets us
  // auto-advance focus, jump back on backspace, and auto-submit as soon as
  // the 6th digit lands (paste or type).
  const [digits, setDigits] = useState<string[]>(EMPTY_DIGITS)
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const [cooldown, setCooldown] = useState(initialWait ?? DEFAULT_COOLDOWN_SECONDS)
  const boxRefs = useRef<Array<HTMLInputElement | null>>([])
  const autoSubmittedRef = useRef(false)

  const code = digits.join('')

  // Tick the resend cooldown once per second until it reaches zero.
  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown(current => current - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  // A code sent another way (SMS swapped for email) is a new code: start clean.
  useEffect(() => {
    setDigits(EMPTY_DIGITS)
    autoSubmittedRef.current = false
    setCooldown(initialWait ?? DEFAULT_COOLDOWN_SECONDS)
    boxRefs.current[0]?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, target])

  const copy = lang === 'bn'
    ? {
      title: 'কোড দিন',
      sentTo: channel === 'sms' ? 'এই নম্বরে ৬-সংখ্যার কোড পাঠানো হয়েছে' : 'এই ইমেইলে ৬-সংখ্যার কোড পাঠানো হয়েছে',
      verify: 'ভেরিফাই করুন',
      verifying: 'যাচাই হচ্ছে...',
      resend: 'নতুন কোড পাঠান',
      resendIn: (s: number) => `${s} সেকেন্ড পর আবার পাঠানো যাবে`,
      back: 'পেছনে যান',
      resent: 'নতুন কোড পাঠানো হয়েছে',
      invalid: 'সঠিক ৬-সংখ্যার কোড দিন',
      failed: 'কোড যাচাই করা যায়নি',
      resendFailed: 'কোড পাঠানো যায়নি',
    }
    : {
      title: 'Enter the code',
      sentTo: channel === 'sms' ? 'A 6-digit code was sent by SMS to' : 'A 6-digit code was emailed to',
      verify: 'Verify',
      verifying: 'Verifying...',
      resend: 'Resend code',
      resendIn: (s: number) => `Resend available in ${s}s`,
      back: 'Go back',
      resent: 'A new code has been sent',
      invalid: 'Please enter the 6-digit code',
      failed: 'Could not verify the code',
      resendFailed: 'Could not send the code',
    }

  async function verifyCode(candidate: string) {
    if (candidate.length !== OTP_LENGTH || verifying) return

    setVerifying(true)
    try {
      const error = await onSubmit(candidate)
      if (error) {
        toast.error(authMessage(error.message, lang, copy.failed))
        // Wrong code: clear the boxes and let the user retype from scratch.
        setDigits(EMPTY_DIGITS)
        autoSubmittedRef.current = false
        boxRefs.current[0]?.focus()
      }
    } finally {
      setVerifying(false)
    }
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (code.length !== OTP_LENGTH) {
      toast.error(copy.invalid)
      return
    }
    verifyCode(code)
  }

  // Auto-submit the instant all 6 boxes are filled (typed or pasted) - saves
  // an extra click on a code that is only valid for a few minutes.
  useEffect(() => {
    if (code.length === OTP_LENGTH && !autoSubmittedRef.current) {
      autoSubmittedRef.current = true
      verifyCode(code)
    }
    if (code.length < OTP_LENGTH) {
      autoSubmittedRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  function setDigitAt(index: number, value: string) {
    setDigits(prev => {
      const next = [...prev]
      next[index] = value
      return next
    })
  }

  function handleBoxChange(index: number, rawValue: string) {
    const digitsOnly = rawValue.replace(/\D/g, '')

    if (digitsOnly.length > 1) {
      // Several characters landed in one box - a phone offering the code from
      // the SMS fills it this way, and so does predictive text. Spread them
      // across the boxes from here, same as a clipboard paste.
      distributeAcrossBoxes(digitsOnly, index)
      return
    }

    setDigitAt(index, digitsOnly)
    if (digitsOnly && index < OTP_LENGTH - 1) {
      boxRefs.current[index + 1]?.focus()
    }
  }

  function distributeAcrossBoxes(value: string, startIndex: number) {
    setDigits(prev => {
      const next = [...prev]
      let cursor = startIndex
      for (const char of value) {
        if (cursor >= OTP_LENGTH) break
        next[cursor] = char
        cursor += 1
      }
      // Focus the box right after the last one we filled (or the last box).
      const focusIndex = Math.min(cursor, OTP_LENGTH - 1)
      requestAnimationFrame(() => boxRefs.current[focusIndex]?.focus())
      return next
    })
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '')
    if (!pasted) return
    e.preventDefault()
    distributeAcrossBoxes(pasted, 0)
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      // Current box is already empty - jump back and clear the previous one
      // too, so Backspace reliably "eats" one digit per press.
      boxRefs.current[index - 1]?.focus()
      setDigitAt(index - 1, '')
      e.preventDefault()
      return
    }
    if (e.key === 'ArrowLeft' && index > 0) {
      boxRefs.current[index - 1]?.focus()
    }
    if (e.key === 'ArrowRight' && index < OTP_LENGTH - 1) {
      boxRefs.current[index + 1]?.focus()
    }
  }

  async function handleResend() {
    if (cooldown > 0 || resending) return

    setResending(true)
    try {
      const result = await onResend()
      if (result.error) {
        toast.error(authMessage(result.error.message, lang, copy.resendFailed))
        return
      }
      toast.success(copy.resent)
      setDigits(EMPTY_DIGITS)
      autoSubmittedRef.current = false
      setCooldown(result.waitSeconds ?? DEFAULT_COOLDOWN_SECONDS)
      boxRefs.current[0]?.focus()
    } finally {
      setResending(false)
    }
  }

  const Icon = channel === 'sms' ? PhoneCheck : MailCheck

  return (
    <div>
      {/* Header: icon + where the code went */}
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
          <Icon size={26} />
        </div>
        <h2 className="text-xl font-semibold text-slate-800">{copy.title}</h2>
        <p className="mt-1 text-sm text-slate-500">
          {copy.sentTo} <span className="whitespace-nowrap font-semibold text-slate-700">{target}</span>
        </p>
        {note && <p className="mx-auto mt-2 max-w-xs text-xs leading-relaxed text-slate-500">{note}</p>}
      </div>

      <form onSubmit={handleFormSubmit} className="space-y-4">
        {/* Segmented 6-box code entry: auto-advances, supports paste, and
            auto-submits the moment all boxes are filled. */}
        <div className="flex justify-center gap-2" onPaste={handlePaste}>
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={el => { boxRefs.current[index] = el }}
              type="text"
              inputMode="numeric"
              autoComplete={index === 0 ? 'one-time-code' : 'off'}
              aria-label={`${lang === 'bn' ? 'কোডের সংখ্যা' : 'Code digit'} ${index + 1}`}
              maxLength={index === 0 ? OTP_LENGTH : 1}
              value={digit}
              disabled={verifying}
              onChange={e => handleBoxChange(index, e.target.value)}
              onKeyDown={e => handleKeyDown(index, e)}
              onFocus={e => e.target.select()}
              className={`h-12 w-11 rounded-lg border text-center text-xl font-bold text-slate-900 transition-colors focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/20 disabled:opacity-50 sm:h-14 sm:w-12 ${
                digit ? 'border-slate-900 bg-white' : 'border-slate-300 bg-white'
              }`}
            />
          ))}
        </div>

        <button
          type="submit"
          disabled={verifying || code.length !== OTP_LENGTH}
          className="w-full rounded-lg bg-slate-900 py-2.5 font-medium text-white transition-colors hover:bg-black disabled:opacity-50"
        >
          {verifying ? copy.verifying : copy.verify}
        </button>
      </form>

      {/* Resend (with live countdown) + optional back link */}
      <div className="mt-5 flex items-center justify-between gap-3 text-sm">
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || resending}
          className="flex items-center gap-1.5 font-semibold text-slate-900 hover:text-slate-600 disabled:cursor-not-allowed disabled:text-slate-400"
        >
          <RotateCcw size={14} />
          {cooldown > 0 ? copy.resendIn(cooldown) : copy.resend}
        </button>

        {onBack && (
          <button type="button" onClick={onBack} className="text-slate-500 hover:text-slate-700">
            {backLabel || copy.back}
          </button>
        )}
      </div>

      {footer && <div className="mt-4 border-t border-slate-100 pt-4 text-center text-sm">{footer}</div>}
    </div>
  )
}
