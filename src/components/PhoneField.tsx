import React from 'react'

/**
 * A Bangladeshi mobile number: the flag and +88 fixed on the left, the number
 * typed beside them.
 *
 * The prefix is decoration with a purpose - it tells the owner the country
 * code is already there, so they type 017... and not +88017.... Whatever they
 * type is still accepted (with +880, with spaces, with dashes); lib/bdPhone
 * reads all of those, and the value handed up is exactly what was typed.
 *
 * `tall` matches the registration form's 48px fields; without it the field
 * follows .input-auth, as on the sign-in page.
 */
export default function PhoneField({
  id,
  value,
  onChange,
  autoFocus = false,
  required = false,
  disabled = false,
  placeholder = '01XXXXXXXXX',
  square = false,
}: {
  id?: string
  value: string
  onChange: (value: string) => void
  autoFocus?: boolean
  required?: boolean
  disabled?: boolean
  placeholder?: string
  /** The registration form's squarer corners and border; default is the sign-in page's .input look. */
  square?: boolean
}) {
  const shell = square
    ? 'rounded-md border-slate-300 focus-within:border-slate-400 focus-within:ring-slate-900/15'
    : 'rounded-xl border-neutral-200 focus-within:border-neutral-500 focus-within:ring-navy-900/15'

  return (
    <div className={`flex h-12 w-full items-center overflow-hidden border bg-white transition focus-within:ring-2 ${shell} ${disabled ? 'opacity-60' : ''}`}>
      <span className="flex h-full shrink-0 items-center gap-2 border-r border-slate-200 bg-slate-50 pl-3 pr-2.5" aria-hidden="true">
        <BangladeshFlag />
        <span className="text-sm font-semibold text-slate-600">+88</span>
      </span>
      <input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        required={required}
        disabled={disabled}
        maxLength={20}
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm tracking-wide text-slate-900 outline-none placeholder:text-slate-400"
      />
    </div>
  )
}

function BangladeshFlag() {
  return (
    <svg width="22" height="14" viewBox="0 0 20 12" className="shrink-0 rounded-[2px] shadow-[0_0_0_1px_rgba(15,23,42,0.08)]" role="img" aria-label="Bangladesh">
      <rect width="20" height="12" fill="#006A4E" />
      <circle cx="9" cy="6" r="4" fill="#F42A41" />
    </svg>
  )
}
