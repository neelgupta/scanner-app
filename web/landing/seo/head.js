// JSON-LD for the landing page (the meta tags are in app/page.tsx).
// Pure functions (no browser APIs) so scripts/landing-seo.mjs can import them.
import { getSite } from '../config/site.js'
import { FAQ } from '../data/faq.js'
import { STEP_COPY } from '../data/steps-copy.js'

export const FEATURES = [
  'AI business card scanner for networking: reads name, designation, business, phone, email, website and address from a photo',
  'Scan both sides of a card, up to three cards read at a time in the background',
  'Optional Google Sheet in your own account with the card photo saved to your own Drive',
  'Ask Nitya: AI assistant that researches one contact from the card, the company website and the web',
  'AI search in plain language, for example cards from Turkey',
  'AI-drafted WhatsApp and email follow-ups: you review and tap Send',
  'Follow-up reminders and a list of everyone you still need to follow up with',
  'Event tagging, tags, notes and lead status for every contact',
  'Duplicate detection: cards sharing an email or phone are grouped and compared side by side, never merged automatically',
  'Share your own QR card',
  'Web dashboard to manage your contacts on a bigger screen',
]

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

export function buildJsonLd(env) {
  const site = getSite(env)
  const abs = (p) => (site.url ? `${site.url}${p}` : undefined)
  const clean = (o) => JSON.parse(JSON.stringify(o)) // drop undefined
  const graph = [
    clean({
      '@type': 'Organization',
      '@id': abs('/#organization'),
      name: site.name,
      url: abs('/'),
      logo: abs('/icon-512.png'),
    }),
    clean({ '@type': 'WebSite', '@id': abs('/#website'), url: abs('/'), name: site.name, description: site.description, inLanguage: 'en' }),
    // Deliberately no offers / aggregateRating / review: nothing is verified and plans are not shown here.
    clean({
      '@type': 'SoftwareApplication',
      '@id': abs('/#app'),
      name: site.name,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Android, iOS',
      description: site.description,
      url: abs('/'),
      publisher: abs('/#organization') ? { '@id': abs('/#organization') } : undefined,
      featureList: FEATURES,
      screenshot: abs('/og-image.png'),
      installUrl: site.stores.android && env.NEXT_PUBLIC_PLAY_STORE_URL ? site.stores.android : undefined,
    }),
    clean({
      '@type': 'WebPage',
      '@id': abs('/#webpage'),
      url: abs('/'),
      name: site.title,
      description: site.description,
      inLanguage: 'en',
      isPartOf: abs('/#website') ? { '@id': abs('/#website') } : undefined,
      about: abs('/#app') ? { '@id': abs('/#app') } : undefined,
      speakable: { '@type': 'SpeakableSpecification', cssSelector: ['h1', '.hero__lead'] },
    }),
    {
      '@type': 'HowTo',
      name: 'How to turn a business card into a follow-up with NoKard',
      step: STEP_COPY.map((st, i) => ({ '@type': 'HowToStep', position: i + 1, name: st.title, text: st.body })),
    },
    {
      '@type': 'FAQPage',
      mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    },
  ]
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph })
}
