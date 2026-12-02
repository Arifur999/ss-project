import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { getPlatformSettings, savePlatformSettings } from '../../../services/admin.services'

// ---------------------------------------------------------------------------
// The platform settings, shared by the three pages that now each show a part
// of them: prices on Plans & Pricing, the reminder email on Messages, and the
// bKash and support numbers on Settings. They were one page before.
//
// Saving always sends every field, exactly as the old Settings page did, so a
// page that shows only the prices can never blank the reminder email it did
// not display.
// ---------------------------------------------------------------------------

export interface PlatformSettings {
  id: string
  bkash_number: string
  bkash_qr_url: string
  yearly_price: number
  yearly_original_price: number
  monthly_price: number
  support_number: string
  reminder_subject: string
  reminder_body: string
}

export function usePlatformSettings() {
  const [settings, setSettings] = useState<PlatformSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => { void load() }, [])

  async function load() {
    setLoading(true)
    try {
      setSettings(await getPlatformSettings())
    } catch (error: any) {
      toast.error(error.message || 'Failed to load settings')
    } finally {
      setLoading(false)
    }
  }

  function update<K extends keyof PlatformSettings>(field: K, value: PlatformSettings[K]) {
    setSettings(previous => (previous ? { ...previous, [field]: value } : previous))
  }

  async function save(message = 'Settings saved') {
    if (!settings) return
    setSaving(true)
    try {
      const saved = await savePlatformSettings({
        bkash_number: settings.bkash_number,
        bkash_qr_url: settings.bkash_qr_url,
        yearly_price: Number(settings.yearly_price) || 0,
        yearly_original_price: Number(settings.yearly_original_price) || 0,
        monthly_price: Number(settings.monthly_price) || 0,
        support_number: settings.support_number || '',
        reminder_subject: settings.reminder_subject,
        reminder_body: settings.reminder_body,
      })
      setSettings(saved)
      toast.success(message)
    } catch (error: any) {
      toast.error(error.message || 'Failed to save settings')
    } finally {
      setSaving(false)
    }
  }

  return { settings, setSettings, loading, saving, update, save, reload: load }
}
