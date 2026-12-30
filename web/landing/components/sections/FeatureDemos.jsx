import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Search, Sparkles, CalendarDays, MapPin } from 'lucide-react'
import { useInViewFlag, usePrefersReducedMotion } from '../../lib/hooks'

/** Steps through `durations` (ms) in a loop while `active`. Reduced motion: shows the `rest` step, no loop. */
function useLoop(durations, active, rest) {
  const reduced = usePrefersReducedMotion()
  const [step, setStep] = useState(0)
  useEffect(() => {
    if (!active || reduced) return undefined
    const id = setTimeout(() => setStep((s) => (s + 1) % durations.length), durations[step])
    return () => clearTimeout(id)
  }, [active, reduced, step, durations])
  return reduced ? rest : step
}

/** Brand-blue pointer with a NoKard name tag. It glides to the centre of the element matching `target` (CSS selector inside its demo); `click` fires a ripple. */
function Cursor({ target, click }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    const stage = el && el.closest('.demo')
    const t = stage && stage.querySelector(target)
    if (!t) return
    const s = stage.getBoundingClientRect()
    const r = t.getBoundingClientRect()
    if (!r.width || !r.height) return // target hidden at this screen size: keep the cursor where it is
    const first = !el.dataset.ready
    if (first) el.style.transition = 'none'
    el.style.left = `${r.left - s.left + r.width * 0.6}px`
    el.style.top = `${r.top - s.top + r.height * 0.55}px`
    if (first) {
      void el.offsetWidth
      el.style.transition = ''
      el.dataset.ready = '1'
      el.style.opacity = '1'
    }
  }, [target])
  return (
    <span ref={ref} className={`cur${click ? ' is-click' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="28" height="28"><path d="M5 3l14 8-6.2 1.6L9.6 19 5 3z" fill="#7C5CFF" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>
      <em className="cur__tag">NoKard</em>
    </span>
  )
}

function Typed({ text, on }) {
  return on ? <span className="typed" style={{ '--n': text.length }} key="t">{text}</span> : null
}

function Demo({ durations, rest, children, className = '' }) {
  const [ref, inView] = useInViewFlag('0px')
  const step = useLoop(durations, inView, rest)
  return <div ref={ref} className={`demo ${className}`} aria-hidden="true">{children(step)}</div>
}

/* ---- Google Sheet: a new row is typed in ---- */
const SHEET_ROWS = [
  ['Priya Sharma', 'Marketing Head', 'Orbit Labs', 'priya@orbitlabs.in', 'Trade Expo', 'Hot'],
  ['Rahul Verma', 'Founder', 'Kiran Traders', 'rahul@kirantraders.in', 'Trade Expo', 'New'],
  ['Ana Silva', 'Sales Manager', 'Fresh Bowl Foods', 'ana@freshbowl.in', 'Meetup', 'Warm'],
]
const NEW_ROW = ['Vikram Rao', 'Founder', 'Nimbus Tech', 'vikram@nimbustech.in', 'Expo26', 'New']
const STATUS_DOT = { Hot: 'red', Warm: 'amber', New: 'brand' }
const SHEET_T = [900, 800, 2800, 1800, 600]

export function SheetDemo() {
  return (
    <Demo durations={SHEET_T} rest={3} className="demo--sheet">
      {(step) => {
        const adding = step >= 2 && step <= 3
        const tg = ['.sheet th:last-child', '.sheet__new td:nth-child(1)', '.sheet__new td:nth-child(2)', '.sheet__new td:nth-child(5)', '.sheet th:last-child'][step]
        return (
          <>
          <div className="sheet">
            <div className="sheet__bar"><span /><span /><span /><em>NoKard · Cards</em></div>
            <table>
              <thead><tr>{['Name', 'Designation', 'Business', 'Email1', 'Event', 'Status'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {SHEET_ROWS.map((r) => (
                  <tr key={r[0]}>{r.map((c, j) => <td key={j}>{j === 5 ? <span className="status"><i className={`dot dot--${STATUS_DOT[c]}`} />{c}</span> : c}</td>)}</tr>
                ))}
                <tr className={`sheet__new${adding ? ' is-on' : ''}`}>
                  {NEW_ROW.map((c, j) => (
                    <td key={j} style={{ '--d': `${j * 0.38}s` }}>
                      {adding ? (j === 5 ? <span className="status typed-late" style={{ '--d': '2.3s' }}><i className="dot dot--brand" />{c}</span> : <Typed text={c} on />) : '\u200b'}
                    </td>
                  ))}
                </tr>
                <tr className="sheet__blank"><td colSpan={6} /></tr>
              </tbody>
            </table>
          </div>
          <Cursor target={tg} click={step === 1} />
          </>
        )
      }}
    </Demo>
  )
}

/* ---- Ask Nitya ---- */
const NITYA_T = [900, 900, 1500, 1000, 1000, 1000, 1400]
const QS = ['Who is this person?', 'What does their company do?', 'How should I approach them?']

export function NityaDemo() {
  return (
    <Demo durations={NITYA_T} rest={6} className="demo--nitya">
      {(step) => {
        const tg = ['.qs', '.ask', '.ask', '.qs li:nth-child(1)', '.qs li:nth-child(2)', '.qs li:nth-child(3)', '.ask'][step]
        const busy = step === 2
        return (
          <>
            <div className={`ask${busy ? ' is-busy' : ''}`}>
              <Sparkles aria-hidden="true" />
              <strong>{busy ? 'Researching…' : 'Ask Nitya'}</strong>
              <span>{busy ? 'reading the company website' : 'AI about this card'}</span>
            </div>
            <ul className="qs">
              {QS.map((q, i) => <li key={q} className={step >= 3 && step - 3 === i ? 'is-on' : step > 3 + i ? 'is-done' : ''}>{q}</li>)}
            </ul>
            <Cursor target={tg} click={step === 2 || (step >= 3 && step <= 5)} />
          </>
        )
      }}
    </Demo>
  )
}

/* ---- AI search ---- */
const SEARCH_T = [900, 800, 2000, 1500, 900, 1900]

export function SearchDemo() {
  return (
    <Demo durations={SEARCH_T} rest={5} className="demo--search">
      {(step) => {
        const tg = ['.sbar', '.sbar', '.sbar', '.sres li:nth-child(1)', '.chips .chip:nth-child(2)', '.chips .chip:nth-child(2)'][step]
        return (
          <>
            <div className="sbar">
              <Search aria-hidden="true" />
              {step >= 2 ? <><Typed text="cards from Turkey" on={step === 2} />{step > 2 && <span>cards from Turkey</span>}</> : <em>Search, or ask “cards from Turkey”</em>}
            </div>
            <ul className={`sres${step >= 3 ? ' is-on' : ''}`}>
              <li><b>MY</b><span>Mehmet Yilmaz<small>Istanbul Textiles</small></span></li>
              <li><b>AD</b><span>Ayse Demir<small>Ankara Foods</small></span></li>
            </ul>
            <div className="chips">
              <span className="chip is-on-always">All</span>
              <span className={`chip${step >= 5 ? ' is-hot' : ''}`}>Hot leads</span>
              <span className="chip">Follow-up due</span>
            </div>
            <Cursor target={tg} click={step === 4} />
          </>
        )
      }}
    </Demo>
  )
}

/* ---- Events + lead status ---- */
const EVENT_T = [700, 800, 1100, 700, 900, 800, 900, 800, 1500]
const EVENTS = ['Expo26', 'Trade Expo', 'Meetup']
const STATUSES = [['New', 'brand'], ['Hot', 'red'], ['Warm', 'amber'], ['Followed up', 'green'], ['Quoted', 'violet'], ['Cold', 'slate']]

export function EventsDemo() {
  return (
    <Demo durations={EVENT_T} rest={8} className="demo--events">
      {(step) => {
        const tg = ['.picker', '.picker', '.picker', '.picker__menu li:nth-child(1)', '.picker', '.chips--status .chip:nth-child(2)', '.chips--status .chip:nth-child(2)', '.chips--status .chip:nth-child(4)', '.chips--status .chip:nth-child(4)'][step]
        const open = step === 2 || step === 3
        const picked = step >= 4
        const sel = step >= 8 ? 3 : step >= 6 ? 1 : 0
        return (
          <>
            <div className="picker">
              <CalendarDays aria-hidden="true" />
              <span>{picked ? 'Saving to ' : 'Choose event: '}<b>{picked ? 'Expo26' : '…'}</b></span>
              <ChevronDown aria-hidden="true" className={open ? 'is-up' : ''} />
              <ul className={`picker__menu${open ? ' is-open' : ''}`}>
                {EVENTS.map((e, i) => <li key={e} className={step === 3 && i === 0 ? 'is-hover' : ''}>{e}</li>)}
              </ul>
            </div>
            <div className="chips chips--status">
              {STATUSES.map(([n, c], i) => (
                <span key={n} className={`chip${i === sel ? ' is-sel' : ''}`}>{i === sel && <Check aria-hidden="true" />}<i className={`dot dot--${c}`} />{n}</span>
              ))}
            </div>
            <Cursor target={tg} click={step === 2 || step === 4 || step === 6 || step === 8} />
          </>
        )
      }}
    </Demo>
  )
}

/* ---- My network ---- */
const NET_T = [800, 800, 1000, 800, 1700, 1600]

export function NetworkDemo() {
  return (
    <Demo durations={NET_T} rest={5} className="demo--net">
      {(step) => {
        const on = step >= 2
        const far = step >= 4
        const tg = ['.switch', '.switch', '.switch', '.track b', '.track', '.track'][step]
        return (
          <div className="net">
            <div className="net__row">
              <MapPin aria-hidden="true" className={on ? 'is-on' : ''} />
              <p><strong className={on ? 'is-on' : ''}>{on ? 'Active' : 'Off'}</strong><small>{on ? 'People within range can see you' : 'Your location is not shared'}</small></p>
              <span className={`switch${on ? ' is-on' : ''}`}><i /></span>
            </div>
            <div className="net__range">
              <span>Range</span>
              <div className="track"><i style={{ width: far ? '50%' : '20%' }} /><b style={{ left: far ? '50%' : '20%' }} /></div>
              <em>{far ? '15' : '5'} km</em>
            </div>
            <Cursor target={tg} click={step === 2} />
          </div>
        )
      }}
    </Demo>
  )
}
