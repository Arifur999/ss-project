import React, { useEffect, useState } from 'react'
import { CheckCircleIcon as CheckCircle, ConfettiIcon as Confetti } from '@phosphor-icons/react'
import { useAuth } from '../context/AuthContext'
import { useLang } from '../context/LanguageContext'
import { clearTrialWelcome, hasTrialWelcome, trialWelcomeDays } from '../lib/trialWelcome'

const bnDigits = (value: number | string) => String(value).replace(/[0-9]/g, d => '০১২৩৪৫৬৭৮৯'[Number(d)])

// Shown once, right after a new owner confirms their email - see
// lib/trialWelcome. It announces; it does not ask. The trial is already
// running, so the only button closes the popup.
export default function TrialStartedPopup() {
  const { subscription, profile } = useAuth()
  const { lang } = useLang()
  const bn = lang === 'bn'
  const [info, setInfo] = useState<{ days: number; expiry: string } | null>(null)

  useEffect(() => {
    if (info || profile?.role !== 'owner' || !subscription || !hasTrialWelcome()) return
    // Whatever the answer, the flag has done its job: a trial that is not
    // live now will not be "just started" on a later page either.
    clearTrialWelcome()
    const days = trialWelcomeDays(subscription)
    if (days === null || !subscription.expiry_date) return
    setInfo({ days, expiry: subscription.expiry_date })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subscription, profile])

  if (!info) return null

  const close = () => setInfo(null)
  const days = bn ? bnDigits(info.days) : info.days
  const until = new Date(info.expiry).toLocaleDateString(bn ? 'bn-BD' : 'en-GB', {
    day: 'numeric', month: 'long', year: 'numeric',
  })
  const points = bn
    ? ['কোনো পেমেন্ট লাগবে না', 'কারো অনুমোদনের অপেক্ষা নেই', 'সব ফিচার এখনই ব্যবহার করতে পারবেন']
    : ['Nothing to pay', 'No approval to wait for', 'Every feature is open right now']

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4" onClick={close}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trial-started-title"
        className="w-full max-w-md rounded-2xl bg-white p-7 text-center shadow-xl"
        onClick={e => e.stopPropagation()}
      >
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-green-50 text-brand-green">
          <Confetti size={30} weight="duotone" />
        </span>
        <h3 id="trial-started-title" className="mt-4 text-xl font-black text-slate-950">
          {bn ? `আপনার ${days} দিনের ফ্রি ট্রায়াল শুরু হয়েছে` : `Your ${days}-day free trial has started`}
        </h3>
        <p className="mt-1.5 text-sm font-semibold text-slate-500">
          {bn ? `চলবে ${until} পর্যন্ত` : `Runs until ${until}`}
        </p>

        <ul className="mx-auto mt-5 max-w-xs space-y-2 text-left">
          {points.map(point => (
            <li key={point} className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <CheckCircle size={18} weight="fill" className="flex-shrink-0 text-brand-green" />
              {point}
            </li>
          ))}
        </ul>

        <button onClick={close} autoFocus className="btn-primary mt-6 w-full justify-center">
          {bn ? 'ব্যবহার শুরু করুন' : 'Start using Furnify'}
        </button>
      </div>
    </div>
  )
}
