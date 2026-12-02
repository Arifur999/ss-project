import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { BellIcon as Bell, ArrowCounterClockwiseIcon as Reset, FloppyDiskIcon as Save, InfoIcon as Info, PaperPlaneTiltIcon as Send, TrashIcon as Trash } from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { confirmAction } from '../../../components/ConfirmDialog'
import { ShowMore } from '../../../components/ShowMore'
import { useShowMore } from '../../../lib/useShowMore'
import { resetReminderTemplate, sendTestGiftCard, sendTestReminder } from '../../../services/admin.services'
import { deleteNotification, getAdminNotifications, sendNotification, type AdminNotification } from '../../../services/notification.services'
import { when } from './ReviewSheet'
import { usePlatformSettings } from './usePlatformSettings'
import { SACard, SACardHead, SAEmpty, SAHead, SAPage, SARefresh, SATabs } from './ui'

// ---------------------------------------------------------------------------
// Messages: what reaches owners. "Send a notice" is the old Notifications page
// (the bell in every owner's software); "Automatic reminders" holds the expiry
// reminder email and the welcome card, which lived on Settings.
// ---------------------------------------------------------------------------

type Tab = 'notice' | 'auto'

const PLACEHOLDERS = ['{{name}}', '{{business_name}}', '{{days_left}}', '{{expiry_date}}', '{{plan}}']

export default function SuperAdminMessages() {
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'auto' ? 'auto' : 'notice'

  function pick(next: Tab) {
    const nextParams = new URLSearchParams(params)
    if (next === 'notice') nextParams.delete('tab')
    else nextParams.set('tab', next)
    setParams(nextParams, { replace: true })
  }

  return (
    <SAPage>
      <SAHead title="Messages" sub="Send notices to every owner's notification bell, and set the emails that go out by themselves" />
      <SATabs label="Messages" value={tab} onChange={pick} options={[{ value: 'notice', label: 'Send a notice' }, { value: 'auto', label: 'Automatic reminders' }]} />
      {tab === 'notice' ? <Notices /> : <Reminders />}
    </SAPage>
  )
}

function Notices() {
  const [items, setItems] = useState<AdminNotification[]>([])
  const more = useShowMore(items)
  const [loading, setLoading] = useState(true)
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => { void load() }, [])

  async function load() {
    setLoading(true)
    try {
      setItems(await getAdminNotifications())
    } catch (error: any) {
      toast.error(error.message || 'Failed to load notifications')
    } finally {
      setLoading(false)
    }
  }

  async function send() {
    if (!title.trim()) return toast.error('Enter a title')
    if (!message.trim()) return toast.error('Enter a message')
    setSending(true)
    try {
      await sendNotification({ title: title.trim(), message: message.trim() })
      toast.success('Notification sent to all users')
      setTitle('')
      setMessage('')
      await load()
    } catch (error: any) {
      toast.error(error.message || 'Failed to send notification')
    } finally {
      setSending(false)
    }
  }

  async function remove(id: string) {
    if (!(await confirmAction({ title: 'Remove notice?', message: 'It is taken out of every owner’s bell. Continue?', confirmText: 'Yes, remove', cancelText: 'Cancel' }))) return
    try {
      await deleteNotification(id)
      toast.success('Notice removed')
      await load()
    } catch (error: any) {
      toast.error(error.message || 'Failed to remove the notice')
    }
  }

  return (
    <>
      <div className="sa-grid-2">
        <SACard>
          <SACardHead title="New notice" sub="Goes to the bell in every owner's software, on web and on the phone app" />
          <div className="flex flex-col gap-4 border-t px-5 py-5" style={{ borderColor: '#f0f0f4' }}>
            <label className="block">
              <span className="sa-label">Title</span>
              <input className="sa-field" value={title} onChange={event => setTitle(event.target.value)} placeholder="e.g. Scheduled maintenance tonight" maxLength={150} />
            </label>
            <label className="block">
              <span className="sa-label">Message</span>
              <textarea className="sa-field min-h-[150px] resize-y" value={message} onChange={event => setMessage(event.target.value)} placeholder="Bangla or English. Keep it short, owners read it on the phone too." maxLength={2000} />
              <span className="mt-1 block text-right text-[12px] text-[color:var(--sa-faint)]">{message.length}/2000</span>
            </label>
            <div className="flex justify-end gap-2 border-t pt-4" style={{ borderColor: '#f0f0f4' }}>
              <button type="button" className="sa-btn" onClick={() => { setTitle(''); setMessage('') }} disabled={sending || (!title && !message)}>Clear</button>
              <button type="button" className="sa-btn-dark" onClick={send} disabled={sending}>
                <Send size={16} /> {sending ? 'Sending...' : 'Send to all owners'}
              </button>
            </div>
          </div>
        </SACard>

        <div className="flex flex-col gap-4">
          <SACard>
            <SACardHead title="How owners see it" />
            <div className="px-5 pb-5">
              <div className="overflow-hidden rounded-[14px] border" style={{ borderColor: 'var(--sa-line)' }}>
                <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: '#f0f0f4' }}>
                  <span className="text-[14px] font-bold text-[color:var(--sa-ink)]">Notifications</span>
                  <Bell size={16} className="text-[color:var(--sa-muted)]" />
                </div>
                <div className="flex gap-3 bg-[#f8f8fa] px-4 py-3.5">
                  <Info size={18} className="mt-0.5 shrink-0 text-[#2563eb]" />
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-bold text-[color:var(--sa-ink)]">{title.trim() || 'Title'}</p>
                    <p className="whitespace-pre-wrap break-words text-[13px] text-[color:var(--sa-ink-2)]">{message.trim() || 'Your message shows here.'}</p>
                    <p className="mt-1 text-[11.5px] text-[color:var(--sa-faint)]">Just now</p>
                  </div>
                </div>
              </div>
            </div>
          </SACard>
          <div className="sa-note border bg-white text-[color:var(--sa-ink-2)]" style={{ borderColor: 'var(--sa-line)' }}>
            <Info size={17} className="shrink-0 text-[color:var(--sa-muted)]" />
            <span>Owners see it the moment you send. The list below shows how many have read it, and Remove takes it out of their bell.</span>
          </div>
        </div>
      </div>

      <SACard>
        <SACardHead title="Sent notices" sub="Newest first" actions={<SARefresh onClick={load} busy={loading} />} />
        <div className="sa-table-wrap">
          <table className="sa-table" style={{ minWidth: 760 }}>
            <thead><tr><th>Notice</th><th>Date</th><th>Read</th><th className="sa-right">Actions</th></tr></thead>
            <tbody>
              {more.visible.map(item => (
                <tr key={item.id}>
                  <td>
                    <p className="font-bold text-[color:var(--sa-ink)]">{item.title}</p>
                    <p className="line-clamp-2 max-w-[520px] whitespace-pre-wrap break-words text-[12.5px] text-[color:var(--sa-muted)]">{item.message}</p>
                  </td>
                  <td className="whitespace-nowrap">{when(item.created_at)}</td>
                  <td className="whitespace-nowrap font-semibold">{item.read_count} read</td>
                  <td className="sa-right">
                    <button type="button" className="sa-btn-danger sa-btn-sm" onClick={() => remove(item.id)}><Trash size={14} /> Remove</button>
                  </td>
                </tr>
              ))}
              {!loading && items.length === 0 && <tr><td colSpan={4}><SAEmpty>No notices sent yet</SAEmpty></td></tr>}
              {loading && items.length === 0 && <tr><td colSpan={4}><SAEmpty>Loading...</SAEmpty></td></tr>}
              <ShowMore colSpan={4} remaining={more.remaining} step={more.step} onClick={more.showMore} />
            </tbody>
          </table>
        </div>
      </SACard>
    </>
  )
}

function Reminders() {
  const { settings, setSettings, loading, saving, update, save } = usePlatformSettings()
  const [sendingTest, setSendingTest] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [giftCardEmail, setGiftCardEmail] = useState('')
  const [sendingGiftCard, setSendingGiftCard] = useState(false)

  async function handleSendTest() {
    setSendingTest(true)
    try {
      const result = await sendTestReminder()
      toast.success(result.sent ? 'Test email sent - check your inbox' : 'Email is not configured yet - the rendered preview was printed to the server console')
    } catch (error: any) {
      toast.error(error.message || 'Failed to send test email')
    } finally {
      setSendingTest(false)
    }
  }

  async function handleReset() {
    setResetting(true)
    try {
      setSettings(await resetReminderTemplate())
      toast.success('Reminder template reset to the latest default (with the Payment Now button)')
    } catch (error: any) {
      toast.error(error.message || 'Failed to reset template')
    } finally {
      setResetting(false)
    }
  }

  async function handleSendGiftCard() {
    setSendingGiftCard(true)
    try {
      const result = await sendTestGiftCard(giftCardEmail.trim() || undefined)
      toast.success(result.sent ? `Welcome card sent to ${result.to} - check the inbox` : 'Email is not configured yet, so nothing was sent')
    } catch (error: any) {
      toast.error(error.message || 'Failed to send the welcome card')
    } finally {
      setSendingGiftCard(false)
    }
  }

  if (loading || !settings) return <SACard pad><SAEmpty>Loading reminders...</SAEmpty></SACard>

  return (
    <div className="sa-grid-d">
      <SACard>
        <SACardHead
          title="Plan ending reminder"
          sub="An email sent by itself 15, 7 and 3 days before an owner's plan or trial ends"
          actions={<button type="button" className="sa-btn-dark sa-btn-sm" onClick={() => save('Reminder saved')} disabled={saving}><Save size={14} /> {saving ? 'Saving...' : 'Save'}</button>}
        />
        <div className="flex flex-col gap-4 border-t px-5 py-5" style={{ borderColor: '#f0f0f4' }}>
          <div>
            <p className="mb-1.5 text-[12.5px] text-[color:var(--sa-muted)]">These fill themselves in, in the subject or the body:</p>
            <div className="flex flex-wrap gap-1.5">
              {PLACEHOLDERS.map(token => <code key={token} className="rounded-md bg-[#f4f4f5] px-1.5 py-0.5 text-[11.5px] font-semibold text-[color:var(--sa-ink-2)]">{token}</code>)}
            </div>
          </div>
          <label className="block">
            <span className="sa-label">Subject</span>
            <input className="sa-field" value={settings.reminder_subject} onChange={event => update('reminder_subject', event.target.value)} />
          </label>
          <label className="block">
            <span className="sa-label">Body (HTML)</span>
            <textarea className="sa-field min-h-[240px] font-mono text-[12px]" value={settings.reminder_body} onChange={event => update('reminder_body', event.target.value)} />
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" className="sa-btn flex-1" onClick={handleSendTest} disabled={sendingTest}><Send size={16} /> {sendingTest ? 'Sending...' : 'Send a test to myself'}</button>
            <button type="button" className="sa-btn flex-1" onClick={handleReset} disabled={resetting}><Reset size={16} /> {resetting ? 'Resetting...' : 'Back to the default'}</button>
          </div>
          <p className="text-[12px] text-[color:var(--sa-faint)]">"Back to the default" restores the built-in email, with its "Payment Now" button. Save to keep a change.</p>
        </div>
      </SACard>

      <SACard>
        <SACardHead title="Plan welcome card" sub="Sent the moment you approve a plan payment" />
        <div className="flex flex-col gap-3 border-t px-5 py-5" style={{ borderColor: '#f0f0f4' }}>
          <p className="text-[13px] leading-relaxed text-[color:var(--sa-ink-2)]">
            The plan and how long it runs, the purchase and end dates, the business name, the receipt, and your support number. It is built from the payment, so the only way to see it is to send a sample.
          </p>
          <label className="block">
            <span className="sa-label">Send the sample to</span>
            <input type="email" className="sa-field" placeholder="Leave empty to send it to yourself" value={giftCardEmail} onChange={event => setGiftCardEmail(event.target.value)} />
          </label>
          <button type="button" className="sa-btn" onClick={handleSendGiftCard} disabled={sendingGiftCard}><Send size={16} /> {sendingGiftCard ? 'Sending...' : 'Send a sample welcome card'}</button>
          <p className="text-[12px] text-[color:var(--sa-faint)]">The sample uses a placeholder invoice number and TrxID.</p>
        </div>
      </SACard>
    </div>
  )
}
