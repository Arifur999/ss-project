import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { EyeIcon as Eye, EyeSlashIcon as EyeOff, LockIcon as Lock, UserIcon as User, ShieldCheckIcon as ShieldCheck } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { Lang, useLang } from '../context/LanguageContext'
import { useBusinessBrandName } from '../lib/businessBrand'
import { authMessage } from '../lib/authMessages'
import { identifierValue, parseLoginIdentifier } from '../lib/loginIdentifier'
import { forgotPasswordRequest, resetPasswordRequest, type CodeChannel } from '../services/auth.services'
import AuthShell from '../components/AuthShell'

// A forgotten password is reset with a code sent to something the account has
// proved it owns - the phone for an account that signs in with one, the inbox
// otherwise. The owner types whichever they remember; where the code actually
// went is the server's answer, shown back masked.

const copy = {
  en: {
    heading: 'Reset your password securely.',
    subtitle: "Enter your phone number or email and we'll send a 6-digit code to set a new password.",
    startTitle: 'Forgot password',
    startHint: "Enter your phone number or email — we'll send you a reset code.",
    resetTitle: 'Set a new password',
    sentSms: 'Enter the 6-digit code we texted to',
    sentEmail: 'Enter the 6-digit code we emailed to',
    identifier: 'Phone number or email',
    identifierPlaceholder: '01XXXXXXXXX or you@example.com',
    code: 'Reset code',
    newPass: 'New password',
    confirmPass: 'Confirm password',
    sendCode: 'Send reset code',
    resetBtn: 'Reset password',
    backToLogin: 'Back to sign in',
    resend: 'Resend code',
    badIdentifier: 'Please enter a valid phone number or email address',
    sendFailed: 'Failed to send code',
    resetFailed: 'Failed to reset password',
    badCode: 'Enter the 6-digit code',
    shortPass: 'Password must be at least 8 characters',
    mismatch: 'Passwords do not match',
  },
  bn: {
    heading: 'নিরাপদে পাসওয়ার্ড রিসেট করুন।',
    subtitle: 'ফোন নম্বর অথবা ইমেইল দিন — নতুন পাসওয়ার্ড সেট করতে ৬-সংখ্যার কোড পাঠাব।',
    startTitle: 'পাসওয়ার্ড ভুলে গেছেন',
    startHint: 'আপনার ফোন নম্বর অথবা ইমেইল দিন — রিসেট কোড পাঠানো হবে।',
    resetTitle: 'নতুন পাসওয়ার্ড দিন',
    sentSms: 'এই নম্বরে পাঠানো ৬-সংখ্যার কোডটি দিন:',
    sentEmail: 'এই ইমেইলে পাঠানো ৬-সংখ্যার কোডটি দিন:',
    identifier: 'ফোন নম্বর অথবা ইমেইল',
    identifierPlaceholder: '01XXXXXXXXX অথবা you@example.com',
    code: 'রিসেট কোড',
    newPass: 'নতুন পাসওয়ার্ড',
    confirmPass: 'পাসওয়ার্ড নিশ্চিত করুন',
    sendCode: 'রিসেট কোড পাঠান',
    resetBtn: 'পাসওয়ার্ড রিসেট করুন',
    backToLogin: 'সাইন ইন-এ ফিরুন',
    resend: 'আবার কোড পাঠান',
    badIdentifier: 'সঠিক ফোন নম্বর অথবা ইমেইল দিন',
    sendFailed: 'কোড পাঠানো যায়নি',
    resetFailed: 'পাসওয়ার্ড রিসেট করা যায়নি',
    badCode: '৬-সংখ্যার কোড দিন',
    shortPass: 'পাসওয়ার্ড অন্তত ৮ অক্ষর',
    mismatch: 'পাসওয়ার্ড মিলছে না',
  },
} satisfies Record<Lang, Record<string, string>>

export default function ForgotPassword() {
  const { lang, setLang } = useLang()
  const businessName = useBusinessBrandName()
  const navigate = useNavigate()
  const t = copy[lang]

  const [step, setStep] = useState<'start' | 'reset'>('start')
  const [identifier, setIdentifier] = useState('')
  // Where the code went, as the server reported it.
  const [sent, setSent] = useState<{ channel: CodeChannel; target: string } | null>(null)
  const [otp, setOtp] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)

  const typed = () => {
    const parsed = parseLoginIdentifier(identifier)
    return parsed ? identifierValue(parsed) : null
  }

  async function sendCode(e: React.FormEvent) {
    e.preventDefault()
    const value = typed()
    if (!value) return toast.error(t.badIdentifier)
    setLoading(true)
    try {
      const result = await forgotPasswordRequest(value)
      toast.success(authMessage(result.message, lang))
      setSent({ channel: result.channel, target: result.target })
      setStep('reset')
    } catch (err: any) {
      toast.error(authMessage(err.message, lang, t.sendFailed))
    } finally {
      setLoading(false)
    }
  }

  async function submitReset(e: React.FormEvent) {
    e.preventDefault()
    const value = typed()
    if (!value) return toast.error(t.badIdentifier)
    if (otp.trim().length !== 6) return toast.error(t.badCode)
    if (password.length < 8) return toast.error(t.shortPass)
    if (password !== confirm) return toast.error(t.mismatch)
    setLoading(true)
    try {
      const result = await resetPasswordRequest(value, otp.trim(), password)
      toast.success(authMessage(result.message, lang))
      navigate('/login')
    } catch (err: any) {
      toast.error(authMessage(err.message, lang, t.resetFailed))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      image="/auth-login.jpg"
      imageAlt={businessName}
      brandName={businessName}
      heading={t.heading}
      subtitle={t.subtitle}
      lang={lang}
      setLang={setLang}
    >
      <div className="mb-7 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
          <ShieldCheck size={22} />
        </div>
        <h2 className="text-2xl font-black text-slate-950">{step === 'start' ? t.startTitle : t.resetTitle}</h2>
        <p className="mt-1.5 text-sm text-slate-500">
          {step === 'start' ? t.startHint : (
            <>
              {sent?.channel === 'email' ? t.sentEmail : t.sentSms}{' '}
              <span className="whitespace-nowrap font-semibold text-slate-700">{sent?.target}</span>
            </>
          )}
        </p>
      </div>

      {step === 'start' ? (
        <form onSubmit={sendCode} className="space-y-4">
          <div>
            <label className="label" htmlFor="forgot-password-f1">{t.identifier}</label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input id="forgot-password-f1" type="text" inputMode="email" autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} className="input input-auth pl-9" placeholder={t.identifierPlaceholder} autoFocus required />
            </div>
          </div>
          <button type="submit" disabled={loading} className="w-full rounded-xl bg-slate-900 py-2.5 font-semibold text-white transition-colors hover:bg-black disabled:opacity-50">
            {loading ? '...' : t.sendCode}
          </button>
        </form>
      ) : (
        <form onSubmit={submitReset} className="space-y-4">
          <div>
            <label className="label" htmlFor="forgot-password-f2">{t.code}</label>
            <input id="forgot-password-f2"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={otp}
              onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
              className="input text-center text-lg font-bold tracking-[0.4em]"
              placeholder="------"
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="forgot-password-f3">{t.newPass}</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input id="forgot-password-f3" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} className="input pl-9 pr-9" required />
              <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="forgot-password-f4">{t.confirmPass}</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
              <input id="forgot-password-f4" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} className="input pl-9" required />
            </div>
          </div>
          <button type="submit" disabled={loading} className="w-full rounded-xl bg-slate-900 py-2.5 font-semibold text-white transition-colors hover:bg-black disabled:opacity-50">
            {loading ? '...' : t.resetBtn}
          </button>
          <button type="button" onClick={sendCode} disabled={loading} className="w-full text-center text-xs font-semibold text-slate-500 hover:text-slate-800">
            {t.resend}
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-slate-500">
        <Link to="/login" className="font-semibold text-slate-900 hover:text-slate-600">{t.backToLogin}</Link>
      </p>
    </AuthShell>
  )
}
