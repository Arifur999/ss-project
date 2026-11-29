// ---------------------------------------------------------------------------
// The guideline videos, in the order somebody setting the software up would
// watch them: register, then the things everything else depends on (business
// profile, suppliers, products), then the day-to-day modules.
//
// A list rather than a table in the database, because these are ten links that
// change a handful of times a year and a settings screen for them would be more
// machinery than the thing it manages. When they need to be editable by the
// owner, this becomes the seed for that table.
//
// Kept out of the page so the ids can be checked by a test: a mistyped id does
// not throw, it renders a grey box and a video that will not play, which is the
// kind of thing nobody notices until a customer asks.
// ---------------------------------------------------------------------------

export interface GuidelineVideo {
  /** The YouTube id, not the whole URL - both the thumbnail and the embed need it alone. */
  id: string
  title: string
  titleBn: string
}

/**
 * The whole course in one sitting, first on the page.
 *
 * Somebody who has just bought the software wants to know what they have
 * bought before they want lesson four, so the long one leads and the numbered
 * ones follow in the order they were recorded.
 */
export const GUIDELINE_VIDEOS: GuidelineVideo[] = [
  { id: 'j8Oi46hIHyo', title: 'Full guide: A to Z setup', titleBn: 'ফুল গাইড | শুরু থেকে শেষ (A to Z সেটআপ)' },
  { id: '-GYkzSaiZlQ', title: '01 - Introduction', titleBn: '০১ | পরিচিতি' },
  // Tutorial 02 is on YouTube twice under the same title (1ONPf3LEFZ8 and
  // 3iLDMWdmsdc are both "টিউটোরিয়াল 02"). One is listed here; two identical
  // cards would read as a fault in the page rather than a double upload.
  { id: '1ONPf3LEFZ8', title: '02 - Registration & login', titleBn: '০২ | রেজিস্ট্রেশন ও লগইন' },
  { id: 'C9a2MLgM6IQ', title: '03 - Business profile & logo', titleBn: '০৩ | ব্যবসার তথ্য ও লোগো সেটআপ' },
  { id: 'JkZvallos1w', title: '04 - Cash counter, today, notifications & Bangla', titleBn: '০৪ | ক্যাশ কাউন্টার, আজকের হিসাব, নোটিফিকেশন ও বাংলা' },
  { id: '-nmByjSl1Zw', title: '05 - Cash & bank accounts (Balance)', titleBn: '০৫ | ক্যাশ ও ব্যাংক অ্যাকাউন্টের হিসাব (Balance)' },
  { id: '6fZdU9TYqXg', title: '06 - Partner investment & profit (Shareholders)', titleBn: '০৬ | পার্টনারের বিনিয়োগ ও লাভ উত্তোলন (Shareholders)' },
  { id: '5h0CWEPZoEo', title: '07 - Bank loan, installments & lending, with SMS', titleBn: '০৭ | ব্যাংক লোন, কিস্তি ও হাওলাতের হিসাব, SMS সহ' },
  { id: 'hPKT5QtTExY', title: '08 - Daily showroom expenses', titleBn: '০৮ | শোরুমের দৈনিক খরচের হিসাব (Expenses)' },
  { id: 'mO-UPoyKqwk', title: '09 - Bulk upload & price update with Excel', titleBn: '০৯ | এক্সেল দিয়ে প্রোডাক্ট আপলোড ও দাম আপডেট' },
  { id: 'lObF9xc4ul8', title: '10 - Suppliers & their opening balances', titleBn: '১০ | সাপ্লায়ার যোগ ও আগের দেনা-পাওনা তোলা' },
  { id: 'trkUj6lmeJk', title: '11 - Purchase order, receiving & receive memo', titleBn: '১১ | পারচেজ অর্ডার, প্রোডাক্ট রিসিভ ও রিসিভ মেমো' },
  { id: 'xLBZCT00DfY', title: '12 - Bulk SMS to customers & buying SMS', titleBn: '১২ | কাস্টমারদের একসাথে SMS পাঠানো ও SMS কেনা' },
  { id: 'IurpGVxCNtE', title: '13 - Attendance, salary & bonus (Employees)', titleBn: '১৩ | কর্মচারীর হাজিরা, বেতন ও বোনাসের হিসাব' },
  { id: 'Agw-O7Svxi0', title: '14 - Buying a plan & renewing, bKash payment', titleBn: '১৪ | প্ল্যান কেনা ও মেয়াদ বাড়ানো, বিকাশে পেমেন্ট' },
  { id: 'psznMw0DHJo', title: '15 - Support tickets, users & recycle bin', titleBn: '১৫ | সাপোর্ট টিকেট, ইউজার ও রিসাইকেল বিন' },
  { id: 'pB5fQN5t75E', title: '16 - The whole business at a glance (Dashboard)', titleBn: '১৬ | এক নজরে পুরো ব্যবসা: লাভ, বিক্রি, খরচ' },
]

/** The course on YouTube, for anyone who would rather watch it there. */
export const PLAYLIST_URL = 'https://www.youtube.com/playlist?list=PLTd0WCOjFStc'

/** A YouTube id is 11 characters of base64url. Anything else is a typo. */
export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

/**
 * The card's still image.
 *
 * hqdefault rather than maxresdefault: maxres only exists for videos uploaded
 * above 720p and silently 404s otherwise, which would leave some cards blank.
 * hqdefault is 480x360 with black bands top and bottom, so the card crops it to
 * 16:9 with object-cover and the bands go with the crop.
 */
export const thumbnailUrl = (id: string): string => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`

/**
 * The player, built only once somebody presses play.
 *
 * nocookie is YouTube's own no-tracking-until-playback host, and autoplay is on
 * because the press that swapped the image for this frame WAS the request to
 * watch - making them click play a second time is just a worse version of the
 * same card.
 */
export const embedUrl = (id: string): string =>
  `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1`

/** What to open when somebody wants it on YouTube itself. */
export const watchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`
