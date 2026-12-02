import React, { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FloppyDiskIcon as Save, QrCodeIcon as QrCode, ShieldCheckIcon as Shield, CloudArrowUpIcon as Upload } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import SecurityModal from '../../../components/SecurityModal'
import { useAuth } from '../../../context/AuthContext'
import { uploadImage } from '../../../services/product.services'
import { usePlatformSettings } from './usePlatformSettings'
import { SACard, SACardHead, SAEmpty, SAFact, SAHead, SAPage, SAPill, SATabs } from './ui'

// ---------------------------------------------------------------------------
// Settings: where owners send their bKash payments and who they call for help
// (General), and the admin's own sign-in (Security). Prices moved to Plans &
// Pricing and the reminder email to Messages; every field is still saved
// together, as before.
// ---------------------------------------------------------------------------

type Tab = 'general' | 'security'

export default function SuperAdminSettingsPage() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'security' ? 'security' : 'general'

  function pick(next: Tab) {
    const nextParams = new URLSearchParams(params)
    if (next === 'general') nextParams.delete('tab')
    else nextParams.set('tab', next)
    setParams(nextParams, { replace: true })
  }

  return (
    <SAPage>
      <SAHead title="Settings" sub="Payment details owners see, and your own sign-in" />
      <SATabs label="Settings" value={tab} onChange={pick} options={[{ value: 'general', label: 'General' }, { value: 'security', label: 'Security' }]} />
      {tab === 'general' ? <General /> : <Security />}
    </SAPage>
  )
}

function General() {
  const { settings, loading, saving, update, save } = usePlatformSettings()
  const [uploadingQr, setUploadingQr] = useState(false)

  async function handleQrUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setUploadingQr(true)
    try {
      const result = await uploadImage(file)
      update('bkash_qr_url', result.url)
      toast.success('QR code uploaded - remember to save')
    } catch (error: any) {
      toast.error(error.message || 'Failed to upload QR code')
    } finally {
      setUploadingQr(false)
    }
  }

  if (loading || !settings) return <SACard pad><SAEmpty>Loading settings...</SAEmpty></SACard>

  return (
    <div className="sa-grid-d">
      <SACard>
        <SACardHead
          title="bKash payments"
          sub="Owners Send Money here when they buy a plan or an SMS pack"
          actions={<button type="button" className="sa-btn-dark sa-btn-sm" onClick={() => save('Settings saved')} disabled={saving}><Save size={14} /> {saving ? 'Saving...' : 'Save'}</button>}
        />
        <div className="flex flex-col gap-4 border-t px-5 py-5" style={{ borderColor: '#f0f0f4' }}>
          <label className="block">
            <span className="sa-label">bKash number</span>
            <input className="sa-field" value={settings.bkash_number} onChange={event => update('bkash_number', event.target.value.replace(/\D/g, '').slice(0, 11))} placeholder="01XXXXXXXXX" />
            <span className="mt-1 block text-[12px] text-[color:var(--sa-faint)]">Owners "Send Money" to this number.</span>
          </label>
          <label className="block">
            <span className="sa-label">Support number</span>
            <input className="sa-field" value={settings.support_number || ''} onChange={event => update('support_number', event.target.value)} placeholder="+880 1XXXXXXXXX" />
            <span className="mt-1 block text-[12px] text-[color:var(--sa-faint)]">Shown to owners while their payment waits for you, and in the welcome email.</span>
          </label>
          <div>
            <span className="sa-label">bKash QR code</span>
            <div className="flex items-center gap-4">
              {settings.bkash_qr_url
                ? <img src={settings.bkash_qr_url} alt="bKash QR" className="h-20 w-20 rounded-[12px] border object-contain p-1" style={{ borderColor: 'var(--sa-line)' }} />
                : <div className="flex h-20 w-20 items-center justify-center rounded-[12px] border border-dashed text-[color:var(--sa-faint)]" style={{ borderColor: '#d4d4d8' }}><QrCode size={28} /></div>}
              <label className="sa-btn cursor-pointer">
                <Upload size={16} /> {uploadingQr ? 'Uploading...' : 'Upload QR image'}
                <input type="file" accept="image/*" className="hidden" onChange={handleQrUpload} disabled={uploadingQr} />
              </label>
            </div>
          </div>
        </div>
      </SACard>

      <SACard>
        <SACardHead title="Where the rest moved" />
        <div className="px-5 pb-5 text-[13.5px] text-[color:var(--sa-ink-2)]">
          <p className="mb-2">Plan prices are on <b>Plans & Pricing</b>.</p>
          <p>The plan ending reminder email and the welcome card are on <b>Messages › Automatic reminders</b>.</p>
        </div>
      </SACard>
    </div>
  )
}

function Security() {
  const { profile, user } = useAuth()
  const [open, setOpen] = useState(false)
  const verified = Boolean((profile as any)?.phone_verified)
  const twoStep = Boolean((profile as any)?.two_factor_enabled)
  const loginPhone = (profile as any)?.login_phone || ''

  return (
    <div className="sa-grid-d">
      <SACard>
        <SACardHead title="Your sign-in" sub="How you get into Super Admin" actions={<button type="button" className="sa-btn-dark sa-btn-sm" onClick={() => setOpen(true)}><Shield size={14} /> Change</button>} />
        <div className="border-t px-5 py-4" style={{ borderColor: '#f0f0f4' }}>
          <SAFact label="Email">{user?.email || '-'}</SAFact>
          <SAFact label="Sign-in number">
            {loginPhone ? <span className="inline-flex items-center gap-2">{loginPhone} {verified ? <SAPill tone="green" small>Verified</SAPill> : <SAPill tone="amber" small>Not verified</SAPill>}</span> : 'Not set'}
          </SAFact>
          <SAFact label="Two-step sign-in">{twoStep ? <SAPill tone="green" small>On</SAPill> : <SAPill tone="red" small>Off</SAPill>}</SAFact>
        </div>
      </SACard>
      <SACard>
        <SACardHead title="Why it matters" />
        <p className="px-5 pb-5 text-[13.5px] leading-relaxed text-[color:var(--sa-ink-2)]">
          This account can approve payments, change any owner's plan and reset a workspace. Turning two-step sign-in on asks for a code after your password, so a password alone is never enough to get in.
        </p>
      </SACard>
      {open && <SecurityModal onClose={() => setOpen(false)} />}
    </div>
  )
}
