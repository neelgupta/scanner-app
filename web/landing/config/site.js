// Single source for URLs and global copy. Never hard-code a CTA/blog URL anywhere else.
// Env (see .env.example): NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_BLOG_URL, NEXT_PUBLIC_PLAY_STORE_URL, NEXT_PUBLIC_APP_STORE_URL
import { getStoreUrls } from './stores.js'

export function getSite(env = {}) {
  const stores = getStoreUrls(env)
  return {
    name: 'NoKard',
    tagline: 'No more cards. Just smart connections.',
    url: (env.NEXT_PUBLIC_SITE_URL || 'https://nokard.in').trim().replace(/\/$/, ''),
    // Store links (placeholders until the apps are published, see config/stores.js).
    stores,
    downloadUrl: stores.android,
    // Separate WordPress blog. Intentionally NO default: the URL is not known yet.
    blogUrl: (env.NEXT_PUBLIC_BLOG_URL || '').trim(),
    freeScans: 10,
    title: 'NoKard – AI Business Card Scanner & Networking Follow-up App',
    description:
      "Scan business cards and grow your network. NoKard's AI reads the details, researches the contact, saves to Google Sheets and drafts your follow-up. 10 free scans.",
  }
}

// Next inlines NEXT_PUBLIC_* at build time only when each one is written out in full.
export const ENV = {
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_BLOG_URL: process.env.NEXT_PUBLIC_BLOG_URL,
  NEXT_PUBLIC_PLAY_STORE_URL: process.env.NEXT_PUBLIC_PLAY_STORE_URL,
  NEXT_PUBLIC_APP_STORE_URL: process.env.NEXT_PUBLIC_APP_STORE_URL,
}

export const SITE = getSite(ENV)

/** Blog link rule: the Blog link/banner is always shown (owner decision, nothing hidden for the blog). No URL configured => no invented link: href falls back to '#blog' until NEXT_PUBLIC_BLOG_URL is set. */
export const BLOG = {
  enabled: true,
  href: SITE.blogUrl || '#blog',
  // Owner decision: the blog opens in the SAME tab so the two sites feel like one website (no target=_blank).
  external: false,
}
