import { http } from '../lib/httpClient'


export interface AuthAccount {
  user: { id: string; email: string }
  profile: any
  subscription: any
}

// Login/register can answer in two shapes:
//  - a full AuthAccount when the user is verified and logged in, or
//  - { needsEmailConfirmation: true, email } when an OTP was emailed and the
//    frontend must show the verification screen first.
export interface NeedsEmailConfirmation {
  needsEmailConfirmation: true
  email: string
}

export type AuthResult = AuthAccount | NeedsEmailConfirmation

export const loginRequest = (email: string, password: string) =>
  http.post<AuthResult>('/auth/login', { email, password })

export const registerOwnerRequest = (input: {
  fullName: string
  businessName: string
  phone: string
  email: string
  password: string
  address?: string
}) => http.post<AuthResult>('/auth/register', input)

// Step 2: submit the 6-digit emailed code -> verified + logged in (cookies set).
export const verifyOtpRequest = (email: string, otp: string) =>
  http.post<AuthAccount>('/auth/verify-otp', { email, otp })

// "Didn't get the code?" - server enforces a 60s cooldown between sends.
export const resendOtpRequest = (email: string) =>
  http.post<{ sent: boolean; email: string }>('/auth/resend-otp', { email })

export const getMeRequest = () => http.get<AuthAccount>('/auth/me')

export const logoutRequest = () => http.post<{ loggedOut: boolean }>('/auth/logout')

export const touchActivityRequest = () => http.post<{ touched: boolean }>('/auth/touch-activity')

// ---------------------------------------------------------------------------
// Signing in with a phone number.
//
// Three calls, mirroring hatim_Backend/src/app/module/auth/auth.signin.service:
//   loginStart     a number or an email -> the code screen, or the password box
//   loginWithOtp   the number and the code texted to it
//   loginWithPassword  the password - and, sent again with the code, both
// ---------------------------------------------------------------------------

export type CodeChannel = 'sms' | 'email'

/** A code is on its way (or already was): show the code screen. */
export interface CodeSent {
  next: 'otp'
  channel: CodeChannel
  /** Where it went, masked by the server: 017*****678 or ka***@gmail.com. */
  target: string
  /** Seconds until another code may be asked for. */
  waitSeconds: number
  /** Why a code is needed after a correct password. */
  reason?: 'verify_account' | 'confirm_phone' | 'two_factor'
  /** Whether "send it to my email instead" can be offered. */
  canUseEmail?: boolean
  /** The code is only being asked for, not required: "continue without it" can be offered. */
  canSkip?: boolean
}

/** No code was sent: ask for the password. */
export interface PasswordNeeded {
  next: 'password'
  reason: 'password' | 'verify_account' | 'confirm_phone'
}

export const loginStartRequest = (identifier: string) =>
  http.post<CodeSent | PasswordNeeded>('/auth/login/start', { identifier })

export const loginWithOtpRequest = (phone: string, otp: string) =>
  http.post<AuthAccount>('/auth/login/otp', { phone, otp })

export const loginWithPasswordRequest = (input: { identifier: string; password: string; otp?: string; channel?: CodeChannel }) =>
  http.post<AuthAccount | CodeSent>('/auth/login/password', input)

/** Registration on the SMS form: the account exists, a code has gone out. */
export interface NeedsPhoneConfirmation {
  needsPhoneConfirmation: true
  phone: string
  email: string
  channel: CodeChannel
  target: string
}

export const registerOwnerBySmsRequest = (input: {
  fullName: string
  businessName: string
  phone: string
  email: string
  password: string
  address?: string
}) => http.post<NeedsPhoneConfirmation>('/auth/register', { ...input, otpChannel: 'sms' })

// Forgot / reset password, by phone number or email.
export const forgotPasswordRequest = (identifier: string) =>
  http.post<{ channel: CodeChannel; target: string; message: string }>('/auth/password/forgot', { identifier })

export const resetPasswordRequest = (identifier: string, otp: string, password: string) =>
  http.post<{ message: string }>('/auth/password/reset', { identifier, otp, password })

// Settings > Security.
export const setTwoFactorRequest = (enabled: boolean, password: string) =>
  http.put<{ profile: any }>('/auth/two-factor', { enabled, password })

export const requestLoginPhoneChange = (phone: string, password: string) =>
  http.post<CodeSent & { phone: string }>('/auth/login-phone/request', { phone, password })

export const confirmLoginPhoneChange = (phone: string, otp: string) =>
  http.post<{ profile: any }>('/auth/login-phone/confirm', { phone, otp })
