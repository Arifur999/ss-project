import React from 'react'
import { Link } from 'react-router-dom'
import { LockSimpleIcon as Lock, ArrowLeftIcon as ArrowLeft } from '@phosphor-icons/react'
import PageHeader from '../components/PageHeader'
import { useLang } from '../context/LanguageContext'

/**
 * A page that exists but is not open yet.
 *
 * Shown in place of the real one for everything in lib/upcoming. It says so
 * plainly rather than leaving a menu item that does nothing when pressed -
 * the owner should be able to tell "not ready" from "broken" without asking.
 */
export default function ComingSoon() {
  const { t } = useLang()

  return (
    <div className="p-4 sm:p-6">
      <PageHeader title={t('soon_title', 'Coming soon')} subtitle={t('soon_sub', 'This section is being built')} />

      <div className="card mx-auto max-w-lg py-14 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-neutral-100 text-slate-500">
          <Lock size={26} />
        </div>
        <p className="mt-4 text-lg font-bold text-slate-800">{t('soon_heading', 'Not open yet')}</p>
        <p className="mx-auto mt-2 max-w-sm text-sm text-slate-500">
          {t('soon_body', 'This page is still being worked on. It will open here as soon as it is ready - nothing you have entered is affected.')}
        </p>
        <Link to="/" className="btn-primary mt-6 inline-flex">
          <ArrowLeft size={16} /> {t('soon_back', 'Back to dashboard')}
        </Link>
      </div>
    </div>
  )
}
