// ---------------------------------------------------------------------------
// The server's sign-in messages, in Bangla.
//
// The API answers in English - one wording, shared with the phone app and the
// logs. The sign-in pages are where a shop owner meets the product for the
// first time, usually in Bangla, and "Wrong code. 4 attempts left." in the
// middle of a Bangla page reads as something having broken. So the messages
// those pages can receive are translated here.
//
// Matched by pattern, never by exact equality with a whole sentence where a
// number is involved, and anything unrecognised is shown as the server sent
// it: a new message nobody has translated yet must still be readable.
// ---------------------------------------------------------------------------

const bnDigits = (value: string | number) => String(value).replace(/[0-9]/g, digit => '০১২৩৪৫৬৭৮৯'[Number(digit)])

type Rule = [pattern: RegExp, bn: (match: RegExpMatchArray) => string]

const RULES: Rule[] = [
  [/^Wrong code\. (\d+) attempts? left/i, m => `কোডটি ভুল। আর ${bnDigits(m[1])} বার চেষ্টা করতে পারবেন।`],
  [/^Wrong code\. Please request a new one/i, () => 'কোডটি ভুল। নতুন কোড নিন।'],
  [/^This code has expired/i, () => 'কোডের মেয়াদ শেষ। নতুন কোড নিন।'],
  [/^Too many wrong attempts/i, () => 'অনেকবার ভুল কোড দেওয়া হয়েছে। নতুন কোড নিন।'],
  [/^No verification code found/i, () => 'কোনো কোড পাওয়া যায়নি। নতুন কোড নিন।'],
  [/^Please wait (\d+) seconds/i, m => `${bnDigits(m[1])} সেকেন্ড পর আবার কোড চাইতে পারবেন।`],
  [/^Too many codes were requested for this number/i, () => 'এই নম্বরে অনেকবার কোড চাওয়া হয়েছে। কিছুক্ষণ পর চেষ্টা করুন, অথবা পাসওয়ার্ড দিয়ে লগইন করুন।'],
  [/^Too many requests for a code/i, () => 'অনেকবার কোড চাওয়া হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।'],
  [/^Too many attempts/i, () => 'অনেকবার চেষ্টা করা হয়েছে। কয়েক মিনিট পর আবার চেষ্টা করুন।'],
  [/^We could not send the code right now/i, () => 'এই মুহূর্তে কোড পাঠানো যাচ্ছে না। একটু পর চেষ্টা করুন, অথবা পাসওয়ার্ড দিয়ে লগইন করুন।'],
  [/^Wrong phone number, email or password/i, () => 'ফোন নম্বর, ইমেইল অথবা পাসওয়ার্ড ভুল।'],
  [/^Invalid email or password/i, () => 'ইমেইল অথবা পাসওয়ার্ড ভুল।'],
  [/^Wrong password/i, () => 'পাসওয়ার্ড ভুল।'],
  [/^No account uses this phone number/i, () => 'এই নম্বরে কোনো অ্যাকাউন্ট নেই। নম্বরটি মিলিয়ে দেখুন, অথবা রেজিস্টার করুন।'],
  [/^This email is not registered/i, () => 'এই ইমেইলে কোনো অ্যাকাউন্ট নেই।'],
  [/^No account found/i, () => 'কোনো অ্যাকাউন্ট পাওয়া যায়নি।'],
  [/^An account already uses this phone number/i, () => 'এই নম্বরে আগে থেকেই একটি অ্যাকাউন্ট আছে। লগইন করুন।'],
  [/^An account with this email already exists/i, () => 'এই ইমেইলে আগে থেকেই একটি অ্যাকাউন্ট আছে।'],
  [/^Another account already signs in with this phone number/i, () => 'এই নম্বর দিয়ে অন্য একটি অ্যাকাউন্টে লগইন করা হয়।'],
  [/^This is already your sign-in number/i, () => 'এটিই আপনার বর্তমান লগইন নম্বর।'],
  [/^This account was never confirmed/i, () => 'এই অ্যাকাউন্টটি যাচাই করা হয়নি। নতুন করে রেজিস্টার করুন।'],
  [/^Your account has been deactivated/i, () => 'আপনার অ্যাকাউন্টটি বন্ধ করা আছে। মালিক বা অ্যাডমিনের সাথে যোগাযোগ করুন।'],
  [/^Please enter a valid phone number or email/i, () => 'সঠিক ফোন নম্বর অথবা ইমেইল দিন।'],
  [/^Phone number must be 11 digits/i, () => 'ফোন নম্বর ১১ ডিজিটের হতে হবে এবং ০১ দিয়ে শুরু হবে (যেমন ০১৭১২৩৪৫৬৭৮)।'],
  [/^The code is 6 digits/i, () => 'কোডটি ৬ সংখ্যার।'],
  [/^Password must be at least (\d+) characters/i, m => `পাসওয়ার্ড অন্তত ${bnDigits(m[1])} অক্ষরের হতে হবে।`],
  [/^A reset code has been sent to your phone/i, () => 'আপনার ফোনে রিসেট কোড পাঠানো হয়েছে।'],
  [/^A reset code has been sent to your email/i, () => 'আপনার ইমেইলে রিসেট কোড পাঠানো হয়েছে।'],
  [/^Password reset successfully/i, () => 'পাসওয়ার্ড বদলানো হয়েছে। নতুন পাসওয়ার্ড দিয়ে লগইন করুন।'],
]

/** The message to show: translated for Bangla when it is one we know, otherwise as sent. */
export function authMessage(message: string | null | undefined, lang: 'en' | 'bn', fallback = ''): string {
  const text = String(message || '').trim()
  if (!text) return fallback
  if (lang !== 'bn') return text
  for (const [pattern, bn] of RULES) {
    const match = text.match(pattern)
    if (match) return bn(match)
  }
  return text
}
