import React, { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  ChartBarIcon as Reports,
  CheckCircleIcon as Approvals,
  GaugeIcon as Overview,
  GearSixIcon as Settings,
  ListIcon as Menu,
  MagnifyingGlassIcon as Search,
  MegaphoneIcon as Messages,
  ChatTextIcon as Sms,
  PulseIcon as Activity,
  ShieldCheckIcon as Shield,
  SignOutIcon as LogOut,
  TagIcon as Plans,
  UsersIcon as Customers,
  WalletIcon as Finance,
  WhatsappLogoIcon as Support,
  XIcon as Close,
} from '@phosphor-icons/react'
import toast from 'react-hot-toast'
import { useAuth } from '../../../context/AuthContext'
import { useSupportBadge } from '../../../lib/useSupportBadge'
import ErrorBoundary from '../../../components/ErrorBoundary'
import NotificationBell from '../../../components/NotificationBell'
import SecurityModal from '../../../components/SecurityModal'
import { initials } from './ui'
import { useApprovalCount } from './useApprovalCount'
import './sa.css'

// ---------------------------------------------------------------------------
// The super admin's own frame, from the design canvas: the dark menu grouped
// into Customers / Growth / Insights / System, and a white sheet with a search
// bar across its top. It replaces the shop owners' Layout for /super-admin
// only - nothing here is shared with the owners' screens.
// ---------------------------------------------------------------------------

type NavItem = { to: string; label: string; icon: React.ReactNode; badge?: number; end?: boolean; also?: string[] }
type NavGroup = { label: string; items: NavItem[] }

export default function SuperAdminLayout() {
  const { profile, user, signOut } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const supportBadge = useSupportBadge()
  const approvals = useApprovalCount()
  const [menuOpen, setMenuOpen] = useState(false)
  const [avatarOpen, setAvatarOpen] = useState(false)
  const [security, setSecurity] = useState(false)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const mainRef = useRef<HTMLElement>(null)
  const avatarRef = useRef<HTMLDivElement>(null)

  const groups: NavGroup[] = [
    {
      label: '',
      items: [
        { to: '/super-admin', label: 'Overview', icon: <Overview size={18} />, end: true },
        { to: '/super-admin/approvals', label: 'Approvals', icon: <Approvals size={18} />, badge: approvals },
      ],
    },
    {
      label: 'CUSTOMERS',
      items: [
        { to: '/super-admin/customers', label: 'Customers', icon: <Customers size={18} /> },
        { to: '/super-admin/plans', label: 'Plans & Pricing', icon: <Plans size={18} /> },
      ],
    },
    {
      label: 'GROWTH',
      items: [
        { to: '/super-admin/messages', label: 'Messages', icon: <Messages size={18} /> },
        { to: '/super-admin/sms', label: 'SMS', icon: <Sms size={18} /> },
        { to: '/super-admin/support', label: 'Support', icon: <Support size={18} />, badge: supportBadge },
      ],
    },
    {
      label: 'INSIGHTS',
      items: [
        { to: '/super-admin/reports', label: 'Reports', icon: <Reports size={18} /> },
        { to: '/super-admin/finance', label: 'Finance', icon: <Finance size={18} /> },
        { to: '/super-admin/activity', label: 'Activity log', icon: <Activity size={18} /> },
      ],
    },
    {
      label: 'SYSTEM',
      items: [{ to: '/super-admin/settings', label: 'Settings', icon: <Settings size={18} /> }],
    },
  ]

  // The page scrolls inside <main>; a new page starts at the top.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, left: 0 })
    setMenuOpen(false)
  }, [location.pathname])

  // Ctrl K (or Cmd K) puts the cursor in the search box, as the hint says.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    function onDoc(event: MouseEvent) {
      if (avatarRef.current && !avatarRef.current.contains(event.target as Node)) setAvatarOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  // One search for the whole admin: it opens Customers with the words already
  // typed in, which is where a business, an owner or a phone number lives.
  function submitSearch(event: React.FormEvent) {
    event.preventDefault()
    const q = query.trim()
    navigate(q ? `/super-admin/customers?q=${encodeURIComponent(q)}` : '/super-admin/customers')
  }

  async function handleSignOut() {
    await signOut()
    toast.success('Signed out')
    navigate('/login')
  }

  const name = profile?.full_name || 'Platform Admin'
  const mark = initials(name) || 'SA'

  const nav = (
    <nav aria-label="Super admin" className="flex h-full flex-col text-white" style={{ padding: '16px 12px 10px 22px' }}>
      <div className="flex items-center gap-2" style={{ padding: '6px 0 6px 2px' }}>
        <img src="/logo-light.png" alt="Furnify" className="h-7 w-auto object-contain" />
        <span className="ml-1 rounded-full px-2 py-[3px] text-[10.5px] font-bold tracking-[0.08em] text-[#e5e7eb]" style={{ background: 'rgba(255,255,255,0.12)' }}>
          ADMIN
        </span>
        <button type="button" className="ml-auto rounded-lg p-1.5 text-white/70 hover:text-white lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu">
          <Close size={18} />
        </button>
      </div>

      <div className="mt-[18px] flex flex-1 flex-col gap-0.5 overflow-y-auto">
        {groups.map(group => (
          <div key={group.label || 'top'} className="mb-2.5 flex flex-col gap-0.5">
            {group.label && <div className="sa-nav-group">{group.label}</div>}
            {group.items.map(item => (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `sa-nav-item ${isActive ? 'active' : ''}`}>
                <span className="flex shrink-0">{item.icon}</span>
                <span className="truncate">{item.label}</span>
                {!!item.badge && <span className="sa-nav-badge">{item.badge > 99 ? '99+' : item.badge}</span>}
              </NavLink>
            ))}
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2.5 pl-1.5 pt-3" style={{ borderTop: '1px solid rgba(255,255,255,0.09)' }}>
        <span className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white text-[13px] font-extrabold text-[#040018]">{mark}</span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[13.5px] font-bold">{name}</span>
          <span className="truncate text-xs text-[#a5a3bd]">Super admin</span>
        </span>
        <button
          type="button"
          onClick={handleSignOut}
          aria-label="Log out"
          title="Log out"
          className="ml-auto flex h-[34px] w-[34px] items-center justify-center rounded-[10px] text-[#a5a3bd] hover:bg-white/10 hover:text-white"
        >
          <LogOut size={18} />
        </button>
      </div>
    </nav>
  )

  return (
    <div className="sa-theme flex h-screen overflow-hidden bg-shell antialiased" style={{ padding: '11px 12px 12px 0' }}>
      {/* The menu: fixed beside the sheet on a wide screen, a drawer on a phone. */}
      <aside className="hidden w-[268px] shrink-0 lg:block">{nav}</aside>
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-black/50" onClick={() => setMenuOpen(false)} />
          <aside className="relative h-full w-[280px] bg-shell">{nav}</aside>
        </div>
      )}

      <div className="ml-3 flex min-w-0 flex-1 flex-col overflow-hidden rounded-[14px] bg-white lg:ml-0">
        <header className="relative z-30 flex h-16 shrink-0 items-center gap-3 border-b px-4 sm:px-[22px]" style={{ borderColor: 'var(--sa-line-2)' }}>
          <button type="button" className="sa-icon-btn lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          <form onSubmit={submitSearch} className="relative w-full max-w-[440px]" role="search">
            <label htmlFor="sa-q" className="sr-only">Search customers</label>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9ca3af]" />
            <input
              id="sa-q"
              ref={searchRef}
              type="search"
              value={query}
              onChange={event => setQuery(event.target.value)}
              placeholder="Search business, owner, phone or email"
              className="sa-field"
              style={{ paddingLeft: 38, paddingRight: 64, background: '#f8f8fa', borderColor: '#f0f0f4' }}
            />
            <span className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-md border border-[#e5e7eb] bg-white px-1.5 py-0.5 text-[11px] font-bold text-[#9ca3af] sm:inline">
              Ctrl K
            </span>
          </form>

          <div className="ml-auto flex items-center gap-2">
            <NotificationBell />
            <div ref={avatarRef} className="relative">
              <button
                type="button"
                onClick={() => setAvatarOpen(open => !open)}
                aria-haspopup="menu"
                aria-expanded={avatarOpen}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#040018] text-[13px] font-extrabold text-white"
                title={name}
              >
                {mark}
              </button>
              {avatarOpen && (
                <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-64 overflow-hidden rounded-[14px] border bg-white shadow-[0_24px_50px_rgba(15,23,42,0.16)]" style={{ borderColor: 'var(--sa-line-2)' }}>
                  <div className="border-b px-4 py-3" style={{ borderColor: '#f0f0f4' }}>
                    <p className="truncate text-sm font-bold text-[color:var(--sa-ink)]">{name}</p>
                    <p className="truncate text-xs text-[color:var(--sa-muted)]">{user?.email}</p>
                  </div>
                  <div className="p-1.5">
                    <button type="button" role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[color:var(--sa-ink)] hover:bg-[#f5f5f7]" onClick={() => { setAvatarOpen(false); setSecurity(true) }}>
                      <Shield size={16} /> Login & security
                    </button>
                    <button type="button" role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-[#dc2626] hover:bg-[#fef2f2]" onClick={handleSignOut}>
                      <LogOut size={16} /> Log out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main ref={mainRef} className="flex-1 overflow-auto" style={{ background: 'var(--sa-page-bg)' }}>
          <ErrorBoundary resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      {security && <SecurityModal onClose={() => setSecurity(false)} />}
    </div>
  )
}
