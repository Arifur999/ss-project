import React, { useState } from 'react'
import { CheckCircleIcon as CheckCircle, DeviceMobileIcon as Phone, LockIcon as Lock, ShieldCheckIcon as ShieldCheck, WarningCircleIcon as Warning } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import Modal from './Modal'
import PhoneField from './PhoneField'
import { useAuth } from '../context/AuthContext'
import { useLang } from '../context/LanguageContext'
import { authMessage } from '../lib/authMessages'
import { ApiError } from '../lib/httpClient'
import { normalizeBdPhone } from '../lib/bdPhone'
import { confirmLoginPhoneChange, requestLoginPhoneChange, setTwoFactorRequest } from '../services/auth.services'

// ---------------------------------------------------------------------------
// Login & security: the number this account signs in with, and two-step
// sign-in. Opened from the profile menu, for every role - these are a
// person's own sign-in settings, not the workspace's.
//
// Both changes ask for the current password. Somebody sitting down at an
// unlocked computer should not be able to point the account at their own
// phone, or switch the second step off, without it.
// ---------------------------------------------------------------------------

type PhoneStep =
  | { stage: 'idle' }
  | { stage: 'form' }
  // A code has gone to `phone`; `target` is that number as the server masked it.
  | { stage: 'code'; phone: string; target: string }

export default function SecurityModal({ onClose }: { onClose: () => void }) {
  const { profile, refreshAccount } = useAuth()
  const { lang } = useLang()
  const bn = lang === 'bn'

  const loginPhone = profile?.login_phone || ''
  const phoneVerified = Boolean(profile?.phone_verified)
  const twoFactor = Boolean(profile?.two_factor_enabled)

  const [phoneStep, setPhoneStep] = useState<PhoneStep>({ stage: 'idle' })
  const [newPhone, setNewPhone] = useState('')
  const [phonePassword, setPhonePassword] = useState('')
  const [code, setCode] = useState('')
  // null = not being changed; otherwise the value the switch is being set to.
  const [twoFactorTarget, setTwoFactorTarget] = useState<boolean | null>(null)
  const [twoFactorPassword, setTwoFactorPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const t = bn
    ? {
      title: 'লগইন ও নিরাপত্তা',
      numberTitle: 'লগইন নম্বর',
      numberHint: 'এই নম্বরে পাঠানো কোড দিয়ে আপনি লগইন করেন।',
      none: 'কোনো নম্বর সেট করা নেই',
      verified: 'যাচাই করা',
      unverified: 'যাচাই করা হয়নি',
      unverifiedHint: 'নম্বরটি যাচাই করলে পাসওয়ার্ড ছাড়াই, শুধু কোড দিয়ে লগইন করতে পারবেন।',
      change: 'নম্বর বদলান',
      set: 'নম্বর সেট করুন',
      verify: 'নম্বর যাচাই করুন',
      newNumber: 'নতুন লগইন নম্বর',
      password: 'বর্তমান পাসওয়ার্ড',
      sendCode: 'কোড পাঠান',
      codeSent: 'এই নম্বরে ৬-সংখ্যার কোড পাঠানো হয়েছে:',
      codeLabel: 'কোড',
      confirm: 'নিশ্চিত করুন',
      cancel: 'বাতিল',
      badPhone: 'ফোন নম্বর ১১ ডিজিটের হতে হবে এবং ০১ দিয়ে শুরু হবে',
      needPassword: 'পাসওয়ার্ড দিন',
      badCode: '৬-সংখ্যার কোড দিন',
      numberSaved: 'লগইন নম্বর আপডেট হয়েছে',
      twoTitle: 'দুই-ধাপের লগইন',
      twoHint: 'চালু থাকলে পাসওয়ার্ড দিয়ে লগইনের পর একটি কোডও লাগবে।',
      on: 'চালু',
      off: 'বন্ধ',
      turnOn: 'চালু করুন',
      turnOff: 'বন্ধ করুন',
      twoOn: 'দুই-ধাপের লগইন চালু হয়েছে',
      twoOff: 'দুই-ধাপের লগইন বন্ধ হয়েছে',
      confirmOn: 'চালু করতে আপনার পাসওয়ার্ড দিন।',
      confirmOff: 'বন্ধ করতে আপনার পাসওয়ার্ড দিন।',
      failed: 'কাজটি করা যায়নি',
      smsDown: 'এই মুহূর্তে SMS পাঠানো যাচ্ছে না, তাই নম্বরটি এখন যাচাই করা গেল না। একটু পরে আবার চেষ্টা করুন। আপনার লগইনে এতে কোনো সমস্যা হবে না।',
    }
    : {
      title: 'Login & security',
      numberTitle: 'Sign-in number',
      numberHint: 'You sign in with a code sent to this number.',
      none: 'No number set',
      verified: 'Verified',
      unverified: 'Not verified',
      unverifiedHint: 'Verify the number to sign in with a code alone, without your password.',
      change: 'Change number',
      set: 'Set a number',
      verify: 'Verify number',
      newNumber: 'New sign-in number',
      password: 'Current password',
      sendCode: 'Send code',
      codeSent: 'A 6-digit code was sent to',
      codeLabel: 'Code',
      confirm: 'Confirm',
      cancel: 'Cancel',
      badPhone: 'Phone number must be 11 digits and start with 01',
      needPassword: 'Enter your password',
      badCode: 'Enter the 6-digit code',
      numberSaved: 'Sign-in number updated',
      twoTitle: 'Two-step sign-in',
      twoHint: 'When on, signing in with your password also asks for a code.',
      on: 'On',
      off: 'Off',
      turnOn: 'Turn on',
      turnOff: 'Turn off',
      twoOn: 'Two-step sign-in is on',
      twoOff: 'Two-step sign-in is off',
      confirmOn: 'Enter your password to turn it on.',
      confirmOff: 'Enter your password to turn it off.',
      failed: 'That did not work',
      smsDown: 'SMS cannot be sent right now, so the number could not be verified. Please try again later. This does not affect signing in.',
    }

  const fail = (error: unknown) => toast.error(authMessage((error as Error)?.message, lang, t.failed))

  function openPhoneForm() {
    // Verifying the number already on file is the same form with it filled in.
    setNewPhone(loginPhone && !phoneVerified ? loginPhone : '')
    setPhonePassword('')
    setCode('')
    setPhoneStep({ stage: 'form' })
  }

  async function sendPhoneCode(e: React.FormEvent) {
    e.preventDefault()
    const phone = normalizeBdPhone(newPhone)
    if (!phone) return toast.error(t.badPhone)
    if (!phonePassword) return toast.error(t.needPassword)
    setBusy(true)
    try {
      const result = await requestLoginPhoneChange(phone, phonePassword)
      setCode('')
      setPhoneStep({ stage: 'code', phone, target: result.target })
    } catch (error) {
      // The server's wording for "the text could not be sent" is written for
      // somebody trying to sign in ("...or sign in with your password"). Here
      // they are already in, so it is said for this screen instead.
      if (error instanceof ApiError && error.status === 503) {
        toast.error(t.smsDown)
      } else {
        fail(error)
      }
    } finally {
      setBusy(false)
    }
  }

  async function confirmPhone(e: React.FormEvent) {
    e.preventDefault()
    if (phoneStep.stage !== 'code') return
    if (code.length !== 6) return toast.error(t.badCode)
    setBusy(true)
    try {
      await confirmLoginPhoneChange(phoneStep.phone, code)
      await refreshAccount()
      toast.success(t.numberSaved)
      setPhoneStep({ stage: 'idle' })
      setPhonePassword('')
    } catch (error) {
      fail(error)
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  async function saveTwoFactor(e: React.FormEvent) {
    e.preventDefault()
    if (twoFactorTarget === null) return
    if (!twoFactorPassword) return toast.error(t.needPassword)
    setBusy(true)
    try {
      await setTwoFactorRequest(twoFactorTarget, twoFactorPassword)
      await refreshAccount()
      toast.success(twoFactorTarget ? t.twoOn : t.twoOff)
      setTwoFactorTarget(null)
      setTwoFactorPassword('')
    } catch (error) {
      fail(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={t.title} size="sm">
      <div className="space-y-5 pb-1">
        {/* ---- the sign-in number ---- */}
        <section className="rounded-2xl border border-neutral-200 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-700">
              <Phone size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-navy-900">{t.numberTitle}</p>
              <p className="mt-0.5 text-xs text-neutral-500">{t.numberHint}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold tracking-wide text-navy-900">{loginPhone || t.none}</span>
                {loginPhone && (phoneVerified ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-bold text-brand-green">
                    <CheckCircle size={12} weight="fill" /> {t.verified}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                    <Warning size={12} weight="fill" /> {t.unverified}
                  </span>
                ))}
              </div>
              {loginPhone && !phoneVerified && phoneStep.stage === 'idle' && (
                <p className="mt-1.5 text-xs leading-relaxed text-neutral-500">{t.unverifiedHint}</p>
              )}
            </div>
          </div>

          {phoneStep.stage === 'idle' && (
            <button type="button" onClick={openPhoneForm} className="btn-secondary mt-3 w-full justify-center text-xs">
              {!loginPhone ? t.set : phoneVerified ? t.change : t.verify}
            </button>
          )}

          {phoneStep.stage === 'form' && (
            <form onSubmit={sendPhoneCode} className="mt-4 space-y-3 border-t border-neutral-100 pt-4">
              <div>
                <label className="label" htmlFor="security-new-phone">{t.newNumber}</label>
                <PhoneField id="security-new-phone" value={newPhone} onChange={setNewPhone} required autoFocus={!newPhone} />
              </div>
              <div>
                <label className="label" htmlFor="security-phone-password">{t.password}</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input id="security-phone-password" type="password" autoComplete="current-password" value={phonePassword} onChange={e => setPhonePassword(e.target.value)} className="input input-auth pl-9" autoFocus={Boolean(newPhone)} required />
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPhoneStep({ stage: 'idle' })} className="btn-secondary flex-1 justify-center text-xs">{t.cancel}</button>
                <button type="submit" disabled={busy} className="btn-primary flex-1 justify-center text-xs">{t.sendCode}</button>
              </div>
            </form>
          )}

          {phoneStep.stage === 'code' && (
            <form onSubmit={confirmPhone} className="mt-4 space-y-3 border-t border-neutral-100 pt-4">
              <p className="text-xs text-neutral-600">
                {t.codeSent} <span className="whitespace-nowrap font-semibold text-navy-900">{phoneStep.target}</span>
              </p>
              <div>
                <label className="label" htmlFor="security-code">{t.codeLabel}</label>
                <input id="security-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                  className="input input-auth text-center text-lg font-bold tracking-[0.4em]"
                  placeholder="------"
                  autoFocus
                  required
                />
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setPhoneStep({ stage: 'form' })} className="btn-secondary flex-1 justify-center text-xs">{t.cancel}</button>
                <button type="submit" disabled={busy} className="btn-primary flex-1 justify-center text-xs">{t.confirm}</button>
              </div>
            </form>
          )}
        </section>

        {/* ---- two-step sign-in ---- */}
        <section className="rounded-2xl border border-neutral-200 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neutral-100 text-neutral-700">
              <ShieldCheck size={20} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-navy-900">{t.twoTitle}</p>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${twoFactor ? 'bg-green-50 text-brand-green' : 'bg-neutral-100 text-neutral-500'}`}>
                  {twoFactor ? t.on : t.off}
                </span>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-neutral-500">{t.twoHint}</p>
            </div>
          </div>

          {twoFactorTarget === null ? (
            <button
              type="button"
              onClick={() => { setTwoFactorPassword(''); setTwoFactorTarget(!twoFactor) }}
              className="btn-secondary mt-3 w-full justify-center text-xs"
            >
              {twoFactor ? t.turnOff : t.turnOn}
            </button>
          ) : (
            <form onSubmit={saveTwoFactor} className="mt-4 space-y-3 border-t border-neutral-100 pt-4">
              <p className="text-xs text-neutral-600">{twoFactorTarget ? t.confirmOn : t.confirmOff}</p>
              <div>
                <label className="label" htmlFor="security-two-password">{t.password}</label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input id="security-two-password" type="password" autoComplete="current-password" value={twoFactorPassword} onChange={e => setTwoFactorPassword(e.target.value)} className="input input-auth pl-9" autoFocus required />
                </div>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setTwoFactorTarget(null)} className="btn-secondary flex-1 justify-center text-xs">{t.cancel}</button>
                <button type="submit" disabled={busy} className="btn-primary flex-1 justify-center text-xs">{twoFactorTarget ? t.turnOn : t.turnOff}</button>
              </div>
            </form>
          )}
        </section>
      </div>
    </Modal>
  )
}
