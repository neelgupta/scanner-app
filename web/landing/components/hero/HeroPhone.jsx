import { useEffect, useRef, useState } from 'react'
import { useInViewFlag, usePrefersReducedMotion } from '../../lib/hooks'
import PhoneFrame from '../ui/PhoneFrame'
import homeFile from '../../assets/generated/screen-home.webp'
const home = homeFile.src
import chatFile from '../../assets/generated/screen-chat.webp'
const chat = chatFile.src
import contactsFile from '../../assets/generated/screen-contacts.webp'
const contacts = contactsFile.src
import followupsFile from '../../assets/generated/screen-followups.webp'
const followups = followupsFile.src
import contactFile from '../../assets/generated/screen-contact.webp'
const contact = contactFile.src
import mycardFile from '../../assets/generated/screen-mycard.webp'
const mycard = mycardFile.src
import templatesFile from '../../assets/generated/screen-templates.webp'
const templates = templatesFile.src

const HOME = 0, CHAT = 1, CONTACTS = 2, FOLLOWUPS = 3, CONTACT = 4, MYCARD = 5, TEMPLATES = 6
const SCREENS = [
  { src: home, alt: 'NoKard home screen with search, shortcuts, the Scan button and today’s follow-ups' },
  { src: chat, alt: 'NoKard chat screen' },
  { src: contacts, alt: 'NoKard contacts screen' },
  { src: followups, alt: 'NoKard follow-ups screen' },
  { src: contact, alt: 'NoKard contact screen with Call, WhatsApp, Email and Ask Nitya' },
  { src: mycard, alt: 'NoKard My card screen with your QR code' },
  { src: templates, alt: 'NoKard email templates screen' },
]

/* The tour follows the real navigation: [screen it starts on, where the cursor taps (% of the screenshot), screen that opens]. */
const BACK = [11.4, 4.9]
const ACTIONS = [
  [HOME, [16, 23.5], MYCARD],            // "Share my card" shortcut
  [MYCARD, BACK, HOME],                  // back arrow
  [HOME, [50, 93.3], CHAT],              // Chat tab
  [CHAT, [5.6, 5.2], HOME],              // back arrow (no tab bar on Chat)
  [HOME, [36, 93.3], CONTACTS],          // Contacts tab
  [CONTACTS, [50, 21.5], CONTACT],       // tap a contact
  [CONTACT, [70.8, 36.6], TEMPLATES],    // "Email template"
  [TEMPLATES, BACK, CONTACT],            // back arrow
  [CONTACT, BACK, CONTACTS],             // back arrow
  [CONTACTS, [64, 93.3], FOLLOWUPS],     // Follow-ups tab
  [FOLLOWUPS, [50, 20], CONTACT],        // tap a person
  [CONTACT, BACK, FOLLOWUPS],            // back arrow
  [FOLLOWUPS, [22, 93.3], HOME],        // Home tab
]
/* Each action = the cursor glides there, taps (ripple), and the next screen opens. */
const STEPS = [
  { screen: HOME, at: [58, 70], ms: 1100 },
  ...ACTIONS.flatMap(([screen, at]) => [
    { screen, at, ms: screen === HOME ? 1000 : 1500 },
    { screen, at, click: true, ms: 380 },
  ]),
]

/** Hero phone: the NoKard cursor walks through every app screen the way a person would: tabs from Home, back arrows from inner screens, taps on contacts. */
export default function HeroPhone({ width = 'var(--hero-w, 290px)' }) {
  const [ref, inView] = useInViewFlag('0px')
  const reduced = usePrefersReducedMotion()
  const [i, setI] = useState(0)
  const curRef = useRef(null)

  useEffect(() => {
    if (!inView || reduced) return undefined
    const id = setTimeout(() => setI((n) => (n + 1) % STEPS.length), STEPS[i].ms)
    return () => clearTimeout(id)
  }, [inView, reduced, i])

  const step = reduced ? STEPS[0] : STEPS[i]

  /* The cursor lives outside the phone screen (so it is never cropped); place it by measuring the screenshot area. */
  const [ax, ay] = step.at
  useEffect(() => {
    const cur = curRef.current
    const box = ref.current
    const area = box && box.querySelector('.phone__content')
    if (!cur || !area) return
    const place = () => {
      const b = box.getBoundingClientRect()
      const r = area.getBoundingClientRect()
      cur.style.left = `${r.left - b.left + (r.width * ax) / 100}px`
      cur.style.top = `${r.top - b.top + (r.height * ay) / 100}px`
    }
    const first = !cur.dataset.ready
    if (first) cur.style.transition = 'none'
    place()
    if (first) { void cur.offsetWidth; cur.style.transition = ''; cur.dataset.ready = '1'; cur.style.opacity = '1' }
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [ax, ay, ref])
  return (
    <div ref={ref} className="hphone">
      <PhoneFrame width={width}>
        {SCREENS.map((s, n) => (
          <img key={s.src} src={s.src} alt={n === step.screen ? s.alt : ''} aria-hidden={n !== step.screen} className={n === step.screen ? 'is-on' : ''} width="720" height="1492" decoding="async" {...(n === 0 ? { fetchPriority: 'high' } : {})} />
        ))}
      </PhoneFrame>
      <span className={`cur cur--hero${step.click ? ' is-click' : ''}`} ref={curRef} aria-hidden="true">
        <svg viewBox="0 0 24 24" width="28" height="28"><path d="M5 3l14 8-6.2 1.6L9.6 19 5 3z" fill="#7C5CFF" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        <em className="cur__tag">NoKard</em>
      </span>
    </div>
  )
}
