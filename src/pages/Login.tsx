import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LockIcon as Lock, UserIcon as User, EyeIcon as Eye, EyeSlashIcon as EyeOff } from '@phosphor-icons/react'
import { useAuth } from '../context/AuthContext'
import { Lang, useLang } from '../context/LanguageContext'
import toast from 'react-hot-toast'
import { useBusinessBrandName } from '../lib/businessBrand'
import { authMessage } from '../lib/authMessages'
import { ApiError } from '../lib/httpClient'
import { normalizeBdPhone } from '../lib/bdPhone'
import { identifierValue, parseLoginIdentifier } from '../lib/loginIdentifier'
import {
  loginStartRequest,
  loginWithOtpRequest,
  loginWithPasswordRequest,
  type CodeChannel,
  type CodeSent,
} from '../services/auth.services'
import OtpVerifyForm, { type OtpResendResult } from '../components/OtpVerifyForm'
import AuthShell from '../components/AuthShell'
import PhoneField from '../components/PhoneField'

// ---------------------------------------------------------------------------
// Signing in.
//
// The page opens on one field: the phone number. "Continue" asks the server
// what comes next, and the server - not this page - decides it:
//
//   a code     texted to the number; typing it signs in.
//   a password asked for instead, when the number has never been proved by SMS
//              (see hatim_Backend/src/app/shared/loginFlow.ts for why a text
//              message must not open such an account).
//
// "Sign in with password" under the field goes to the password form directly;
// it takes the number or the email address. A correct password signs in, or -
// when two-step sign-in is on, or the first time, to prove the number - is
// followed by a code that is checked together with the password.
// ---------------------------------------------------------------------------

const panelCopy = {
  en: {
    heading: 'Manage your business with confidence.',
    subtitle: 'Sign in to track your sales, stock, accounts and customers — all in one place.',
    title: 'Sign in',
    welcome: 'Enter your phone number to continue.',
    phone: 'Phone number',
    continue: 'Continue',
    usePassword: 'Sign in with password',
    useCode: 'Sign in with a code instead',
    passwordWelcome: 'Enter your phone number or email, and your password.',
    identifier: 'Phone number or email',
    identifierPlaceholder: '01XXXXXXXXX or you@example.com',
    password: 'Password',
    forgot: 'Forgot password?',
    signIn: 'Sign in',
    newOwner: 'New here?',
    register: 'Create an account',
    wait: 'Please wait...',
    badPhone: 'Phone number must be 11 digits and start with 01 (for example 01712345678)',
    badIdentifier: 'Please enter a valid phone number or email address',
    codeSentSms: 'A code was sent to your phone',
    codeSentEmail: 'A code was sent to your email',
    signedIn: 'Signed in successfully!',
    failed: 'Could not sign in',
    confirmPhone: 'This is the first time this number is being used to sign in. Enter your password once to confirm it — after that, a code alone will sign you in.',
    verifyAccount: 'This account has not been confirmed yet. Enter the password you registered with to finish.',
    noteConfirmPhone: 'Confirming your number. From next time, this code alone will sign you in.',
    noteVerifyAccount: 'One last step to open your account.',
    noteTwoFactor: 'Two-step sign-in is on for this account.',
    toEmail: "Not getting the SMS? Send the code to my email",
    tryAgainIn: 'Please try again in {s} seconds',
    skipCode: 'Not getting the SMS? Continue without the code',
    notLinked: 'No account signs in with this number yet. If you opened your account with an email address, enter that email and your password here.',
    emailLogin: 'Sign in with email / password',
    backToPhone: 'Use a different number',
  },
  bn: {
    heading: 'আত্মবিশ্বাসের সাথে ব্যবসা পরিচালনা করুন।',
    subtitle: 'বিক্রি, স্টক, হিসাব ও কাস্টমার — সব এক জায়গায়। সাইন ইন করে শুরু করুন।',
    title: 'সাইন ইন',
    welcome: 'শুরু করতে আপনার ফোন নম্বর দিন।',
    phone: 'ফোন নাম্বার',
    continue: 'এগিয়ে যান',
    usePassword: 'পাসওয়ার্ড দিয়ে লগইন',
    useCode: 'কোড দিয়ে লগইন করুন',
    passwordWelcome: 'আপনার ফোন নম্বর অথবা ইমেইল, এবং পাসওয়ার্ড দিন।',
    identifier: 'ফোন নম্বর অথবা ইমেইল',
    identifierPlaceholder: '01XXXXXXXXX অথবা you@example.com',
    password: 'পাসওয়ার্ড',
    forgot: 'পাসওয়ার্ড ভুলে গেছেন?',
    signIn: 'সাইন ইন',
    newOwner: 'নতুন ব্যবহারকারী?',
    register: 'অ্যাকাউন্ট খুলুন',
    wait: 'অপেক্ষা করুন...',
    badPhone: 'ফোন নম্বর ১১ ডিজিটের হতে হবে এবং ০১ দিয়ে শুরু হবে (যেমন ০১৭১২৩৪৫৬৭৮)',
    badIdentifier: 'সঠিক ফোন নম্বর অথবা ইমেইল দিন',
    codeSentSms: 'আপনার ফোনে একটি কোড পাঠানো হয়েছে',
    codeSentEmail: 'আপনার ইমেইলে একটি কোড পাঠানো হয়েছে',
    signedIn: 'লগইন সফল হয়েছে!',
    failed: 'লগইন করা যায়নি',
    confirmPhone: 'এই নম্বর দিয়ে প্রথমবার লগইন করছেন। একবার পাসওয়ার্ড দিয়ে নম্বরটি নিশ্চিত করুন — এরপর থেকে শুধু কোড দিয়েই লগইন হবে।',
    verifyAccount: 'এই অ্যাকাউন্টটি এখনো যাচাই হয়নি। রেজিস্ট্রেশনের সময়ের পাসওয়ার্ড দিয়ে শেষ করুন।',
    noteConfirmPhone: 'আপনার নম্বর নিশ্চিত করা হচ্ছে। এরপর থেকে শুধু এই কোড দিয়েই লগইন হবে।',
    noteVerifyAccount: 'অ্যাকাউন্ট চালু করার শেষ ধাপ।',
    noteTwoFactor: 'এই অ্যাকাউন্টে দুই-ধাপের লগইন চালু আছে।',
    toEmail: 'SMS পাচ্ছেন না? কোডটি আমার ইমেইলে পাঠান',
    tryAgainIn: '{s} সেকেন্ড পর আবার চেষ্টা করুন',
    skipCode: 'SMS পাচ্ছেন না? কোড ছাড়াই এগিয়ে যান',
    notLinked: 'এই নম্বর দিয়ে এখনো কোনো অ্যাকাউন্টে লগইন করা যায় না। আগে ইমেইল দিয়ে অ্যাকাউন্ট খুলে থাকলে এখানে সেই ইমেইল ও পাসওয়ার্ড দিন।',
    emailLogin: 'ইমেইল / পাসওয়ার্ড দিয়ে লগইন',
    backToPhone: 'অন্য নম্বর ব্যবহার করুন',
  },
} satisfies Record<Lang, Record<string, string>>

/** What the code on screen will be checked with. */
type CodeStep =
  // A code that signs in by itself, for a proved number.
  | { kind: 'code'; phone: string; sent: CodeSent }
  // A code after a correct password, checked together with that password.
  | { kind: 'password'; identifier: string; password: string; sent: CodeSent }

export default function Login() {
  const [mode, setMode] = useState<'phone' | 'password'>('phone')
  const [phone, setPhone] = useState('')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  // Why the password form is showing, when the server sent us there.
  const [passwordReason, setPasswordReason] = useState<'confirm_phone' | 'verify_account' | 'not_linked' | null>(null)
  const [codeStep, setCodeStep] = useState<CodeStep | null>(null)
  const { adoptAccount } = useAuth()
  const { lang, setLang } = useLang()
  const businessName = useBusinessBrandName()
  const navigate = useNavigate()
  const copy = panelCopy[lang]

  const fail = (error: unknown) => toast.error(authMessage((error as Error)?.message, lang, copy.failed))

  // Step 1: the number. The server answers with the code screen (a code is
  // already on its way) or sends us to the password.
  async function submitPhone(e: React.FormEvent) {
    e.preventDefault()
    const normalized = normalizeBdPhone(phone)
    if (!normalized) {
      toast.error(copy.badPhone)
      return
    }

    setLoading(true)
    try {
      const result = await loginStartRequest(normalized)
      if (result.next === 'otp') {
        toast.success(result.channel === 'sms' ? copy.codeSentSms : copy.codeSentEmail)
        setCodeStep({ kind: 'code', phone: normalized, sent: result })
        return
      }
      // The number is known but a text alone may not open it yet.
      setIdentifier(normalized)
      setPassword('')
      setPasswordReason(result.reason === 'password' ? null : result.reason)
      setMode('password')
    } catch (error) {
      // No account signs in with this number. For most people who meet this
      // it is not a mistake: they opened their account with an email address
      // before numbers existed, and theirs was never attached. A red toast
      // told them nothing they could act on - so they are taken to the form
      // that will let them in, and told what to type.
      if (error instanceof ApiError && error.status === 404) {
        setIdentifier('')
        setPassword('')
        setPasswordReason('not_linked')
        setMode('password')
        return
      }
      fail(error)
    } finally {
      setLoading(false)
    }
  }

  // Step 2, the password way. Signs in, or is followed by a code.
  async function submitPassword(e: React.FormEvent) {
    e.preventDefault()
    const parsed = parseLoginIdentifier(identifier)
    if (!parsed) {
      toast.error(copy.badIdentifier)
      return
    }
    const value = identifierValue(parsed)

    setLoading(true)
    try {
      const result = await loginWithPasswordRequest({ identifier: value, password })
      if ('next' in result) {
        toast.success(result.channel === 'sms' ? copy.codeSentSms : copy.codeSentEmail)
        setCodeStep({ kind: 'password', identifier: value, password, sent: result })
        return
      }
      adoptAccount(result)
      toast.success(copy.signedIn)
      navigate('/')
    } catch (error) {
      fail(error)
    } finally {
      setLoading(false)
    }
  }

  async function submitCode(code: string): Promise<Error | null> {
    if (!codeStep) return null
    try {
      const account = codeStep.kind === 'code'
        ? await loginWithOtpRequest(codeStep.phone, code)
        : await loginWithPasswordRequest({ identifier: codeStep.identifier, password: codeStep.password, otp: code })
      // With a code attached the password route only ever answers with an
      // account; the guard is for the type, and for a server that disagrees.
      if ('next' in account) return new Error(copy.failed)
      adoptAccount(account)
      toast.success(copy.signedIn)
      navigate('/')
      return null
    } catch (error) {
      return error instanceof Error ? error : new Error(copy.failed)
    }
  }

  // Ask for the code again - or, with `channel`, by the other route.
  async function sendCodeAgain(channel?: CodeChannel): Promise<OtpResendResult & { channel?: CodeChannel; signedIn?: boolean }> {
    if (!codeStep) return {}
    try {
      if (codeStep.kind === 'code') {
        const result = await loginStartRequest(codeStep.phone)
        if (result.next === 'otp') setCodeStep({ ...codeStep, sent: result })
        return { waitSeconds: result.next === 'otp' ? result.waitSeconds : undefined }
      }
      const result = await loginWithPasswordRequest({ identifier: codeStep.identifier, password: codeStep.password, channel })
      if ('next' in result) {
        setCodeStep({ ...codeStep, sent: result })
        return { waitSeconds: result.waitSeconds, channel: result.channel }
      }
      // The code stopped being needed between the two calls (two-step was
      // switched off elsewhere): the password alone has signed in.
      adoptAccount(result)
      toast.success(copy.signedIn)
      navigate('/')
      return { signedIn: true }
    } catch (error) {
      return { error: error instanceof Error ? error : new Error(copy.failed) }
    }
  }

  async function switchChannel(channel: CodeChannel) {
    const result = await sendCodeAgain(channel)
    if (result.error) {
      fail(result.error)
      return
    }
    if (result.signedIn) return
    // Inside the wait between two codes the server sends nothing new and
    // reports the one still outstanding. Say so, rather than leave a button
    // that appears to have done nothing.
    if (result.channel !== channel) {
      toast(copy.tryAgainIn.replace('{s}', String(result.waitSeconds ?? 60)))
      return
    }
    toast.success(channel === 'email' ? copy.codeSentEmail : copy.codeSentSms)
  }

  function leaveCodeStep() {
    setCodeStep(null)
  }

  function showPasswordForm() {
    setIdentifier(current => current || normalizeBdPhone(phone) || phone.trim())
    setPasswordReason(null)
    setMode('password')
  }

  function showPhoneForm() {
    setPasswordReason(null)
    setMode('phone')
  }

  const codeNote = codeStep?.kind === 'password'
    ? codeStep.sent.reason === 'confirm_phone' ? copy.noteConfirmPhone
      : codeStep.sent.reason === 'verify_account' ? copy.noteVerifyAccount
        : codeStep.sent.reason === 'two_factor' ? copy.noteTwoFactor
          : undefined
    : undefined

  return (
    <AuthShell
      image="/auth-login.jpg"
      imageAlt={businessName}
      brandName={businessName}
      heading={copy.heading}
      subtitle={copy.subtitle}
      lang={lang}
      setLang={setLang}
    >
      {codeStep ? (
        <OtpVerifyForm
          target={codeStep.sent.target}
          channel={codeStep.sent.channel}
          initialWait={codeStep.sent.waitSeconds}
          note={codeNote}
          onSubmit={submitCode}
          onResend={() => sendCodeAgain()}
          onBack={leaveCodeStep}
          backLabel={codeStep.kind === 'code' ? copy.backToPhone : undefined}
          footer={
            codeStep.kind === 'code' ? (
              <button type="button" onClick={() => { leaveCodeStep(); showPasswordForm() }} className="font-semibold text-slate-700 hover:text-slate-950">
                {copy.usePassword}
              </button>
            ) : codeStep.sent.canSkip ? (
              // The code here is asked for, not required: the password was
              // right. Asking for the other route is how the server is told
              // "it has not arrived" - and it answers by signing in.
              <button type="button" onClick={() => switchChannel('email')} className="font-semibold text-slate-700 hover:text-slate-950">
                {copy.skipCode}
              </button>
            ) : codeStep.sent.channel === 'sms' && codeStep.sent.canUseEmail ? (
              <button type="button" onClick={() => switchChannel('email')} className="font-semibold text-slate-700 hover:text-slate-950">
                {copy.toEmail}
              </button>
            ) : undefined
          }
        />
      ) : mode === 'phone' ? (
        <>
          <div className="mb-7 text-center">
            <h2 className="text-2xl font-black text-slate-950">{copy.title}</h2>
            <p className="mt-1.5 text-sm text-slate-500">{copy.welcome}</p>
          </div>

          <form onSubmit={submitPhone} className="space-y-4">
            <div>
              <label className="label" htmlFor="login-phone">
                {copy.phone} <span className="text-red-500">*</span>
              </label>
              <PhoneField id="login-phone" value={phone} onChange={setPhone} autoFocus required />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-slate-900 py-3 font-semibold text-white transition-colors hover:bg-black disabled:opacity-50"
            >
              {loading ? copy.wait : copy.continue}
            </button>
          </form>

          {/* A full-width button, not a line of small text. Every account
              opened before phone sign-in gets in this way, and on the first
              day too many of their owners never found the link. */}
          <button
            type="button"
            onClick={showPasswordForm}
            className="mt-3 w-full rounded-xl border border-slate-300 bg-white py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
          >
            {copy.emailLogin}
          </button>

          <p className="mt-6 text-center text-sm text-slate-500">
            {copy.newOwner} <Link to="/register" className="font-semibold text-slate-900 hover:text-slate-600">{copy.register}</Link>
          </p>
        </>
      ) : (
        <>
          <div className="mb-7 text-center">
            <h2 className="text-2xl font-black text-slate-950">{copy.title}</h2>
            <p className="mt-1.5 text-sm text-slate-500">{copy.passwordWelcome}</p>
          </div>

          {passwordReason && (
            <div className="mb-4 rounded-xl border border-brand-blue/30 bg-brand-blue-soft px-3 py-3 text-sm font-medium leading-relaxed text-brand-blue">
              {passwordReason === 'confirm_phone' ? copy.confirmPhone : passwordReason === 'not_linked' ? copy.notLinked : copy.verifyAccount}
            </div>
          )}

          <form onSubmit={submitPassword} className="space-y-4">
            <div>
              <label className="label" htmlFor="login-identifier">{copy.identifier}</label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input id="login-identifier"
                  type="text"
                  inputMode="email"
                  autoComplete="username"
                  value={identifier}
                  onChange={e => setIdentifier(e.target.value)}
                  className="input input-auth pl-9"
                  placeholder={copy.identifierPlaceholder}
                  required
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="label" htmlFor="login-password">{copy.password}</label>
                <Link to="/forgot-password" className="mb-1 text-xs font-semibold text-slate-500 hover:text-slate-900">
                  {copy.forgot}
                </Link>
              </div>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                <input id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="input input-auth pl-9 pr-9"
                  placeholder="••••••••"
                  autoFocus={Boolean(identifier)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-slate-900 py-3 font-semibold text-white transition-colors hover:bg-black disabled:opacity-50"
            >
              {loading ? copy.wait : copy.signIn}
            </button>
          </form>

          <div className="mt-4 text-center">
            <button type="button" onClick={showPhoneForm} className="text-sm font-semibold text-slate-600 underline-offset-4 hover:text-slate-950 hover:underline">
              {copy.useCode}
            </button>
          </div>

          <p className="mt-6 text-center text-sm text-slate-500">
            {copy.newOwner} <Link to="/register" className="font-semibold text-slate-900 hover:text-slate-600">{copy.register}</Link>
          </p>
        </>
      )}
    </AuthShell>
  )
}
