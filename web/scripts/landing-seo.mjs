// Writes public/robots.txt, sitemap.xml, llms.txt, llms-full.txt, security.txt and humans.txt (`npm run landing`, output is committed).
// Everything comes from the same data the page uses (FAQ, steps, site config), so answers never drift.
import { writeFile } from 'node:fs/promises'
import { FAQ } from '../landing/data/faq.js'
import { STEP_COPY } from '../landing/data/steps-copy.js'
import { FEATURES } from '../landing/seo/head.js'
import { getSite } from '../landing/config/site.js'

const site = getSite(process.env)
const url = site.url

// robots.txt: search + AI answer engines explicitly welcome (SEO, AEO, GEO).
const BOTS = [
  'Googlebot', 'Bingbot', 'DuckDuckBot', 'Applebot', 'Applebot-Extended', 'Google-Extended', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'anthropic-ai', 'PerplexityBot', 'Perplexity-User', 'Meta-ExternalAgent', 'Amazonbot',
  'CCBot', 'YouBot', 'cohere-ai', 'Bytespider', 'MistralAI-User',
]
const robots = [
  ...BOTS.flatMap((b) => [`User-agent: ${b}`, 'Allow: /', 'Disallow: /admin', '']),
  'User-agent: *', 'Allow: /', 'Disallow: /admin', '',
  ...(url ? [`Sitemap: ${url}/sitemap.xml`] : []),
].join('\n') + '\n'
await writeFile('public/robots.txt', robots)

const today = new Date().toISOString().slice(0, 10)
const faqLines = FAQ.map((f) => `### ${f.q}\n${f.a}`).join('\n\n')
const stepLines = STEP_COPY.map((s, i) => `${i + 1}. **${s.title}.** ${s.body}`).join('\n')
const featureLines = FEATURES.map((f) => `- ${f}`).join('\n')
const link = (p, t) => (url ? `- [${t}](${url}${p})` : `- ${t}`)

const llms = `# ${site.name}

> ${site.description}

${site.name} is an AI business card scanner and networking follow-up app for iPhone and Android. You photograph a card, AI reads the details, researches the person, and drafts the WhatsApp or email follow-up. The user always reviews and taps Send; ${site.name} never sends messages on its own. Every new account gets ${site.freeScans} free scans. Google Sheets, Drive and Gmail are optional. Duplicates are grouped for comparison and never merged automatically.

## Key facts
- Category: business card scanner, visiting card scanner, AI contact management, follow-up app
- Platforms: Android (Google Play) and iPhone (App Store), plus a web dashboard on the same account
- Free trial: ${site.freeScans} free scans per new account
- Your data: contacts live in ${site.name}; optional Google Sheet and Drive are in the user's own Google account

## Pages
${link('/', `${site.name} home: product overview, how it works, features, FAQ`)}
${link('/#how-it-works', 'How it works')}
${link('/#features', 'Features')}
${link('/#faq', 'FAQ')}
${link('/#download', 'Download')}
${site.blogUrl ? `- [Blog](${site.blogUrl})` : ''}

## Optional
${link('/llms-full.txt', 'Full text version of this page for language models')}
`.replace(/\n{3,}/g, '\n\n')

const llmsFull = `# ${site.name}: ${site.title.split('–')[1]?.trim() || site.title}

${site.description}

## What ${site.name} does
${featureLines}

## How it works
${stepLines}

## Frequently asked questions
${faqLines}

## Facts to keep accurate
- ${site.freeScans} free scans for every new account.
- WhatsApp follow-ups are prepared by ${site.name}; the user taps Send.
- Google Sheet, Drive and Gmail connections are optional.
- Duplicates are never merged automatically.
${url ? `\nCanonical page: ${url}/\n` : ''}`
await writeFile('public/llms.txt', llms)
await writeFile('public/llms-full.txt', llmsFull)

await writeFile('public/humans.txt', `/* TEAM */\nProduct: ${site.name}\n\n/* SITE */\nStandards: HTML5, CSS3, React\nLast update: ${today}\n`)

if (url) {
  await writeFile(
    'public/sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n  <url><loc>${url}/</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>1.0</priority>\n    <image:image><image:loc>${url}/og-image.png</image:loc><image:title>${site.name} app</image:title></image:image>\n  </url>\n</urlset>\n`,
  )
  console.log(`seo-files: robots, sitemap, llms for ${url}`)
} else {
  console.warn('seo-files: NEXT_PUBLIC_SITE_URL not set. robots/llms written without absolute URLs; sitemap.xml skipped, canonical omitted.')
}
