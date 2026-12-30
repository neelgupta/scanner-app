import { useEffect, useState } from 'react'
import { Briefcase, Check, CheckCheck, Mail, Phone, Send, Table2, User } from 'lucide-react'
import { useInViewFlag, usePrefersReducedMotion } from '../../lib/hooks'

// Timeline of one loop (ms). step -1 = cleared, 0 = card in, 1 = scanning, 2 = fields, 3 = saved, 4 = follow-up draft
const TIMELINE = [
  [0, 900],
  [1, 1700],
  [2, 1700],
  [3, 1700],
  [4, 3400],
  [-1, 600],
]
const STATUS = { '-1': 'Ready to scan', 0: 'Photo taken', 1: 'Reading the card…', 2: 'Card read', 3: 'Saved', 4: 'Follow-up drafted' }

const FIELDS = [
  { icon: User, text: 'Priya Sharma', strong: true },
  { icon: Briefcase, text: 'Marketing Head · Orbit Labs' },
  { icon: Phone, text: '+91 98765 43210' },
  { icon: Mail, text: 'priya.sharma@orbitlabs.in' },
]

/** Looping preview: card → extracted contact → saved → drafted follow-up. */
export default function ScanDemo() {
  const reduced = usePrefersReducedMotion()
  const [ref, inView] = useInViewFlag('0px 0px -10% 0px')
  const [stepState, setStep] = useState(0)
  const step = reduced ? 3 : stepState // reduced motion: static, fully resolved state

  useEffect(() => {
    if (reduced || !inView) return
    let i = Math.max(0, TIMELINE.findIndex(([s]) => s === stepState))
    let timer
    const tick = () => {
      const [s, ms] = TIMELINE[i % TIMELINE.length]
      setStep(s)
      timer = setTimeout(() => { i += 1; tick() }, ms)
    }
    tick()
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduced])

  const on = (n) => step >= n
  return (
    <div ref={ref} className={`scan${step === 1 ? ' is-scanning' : ''}`} role="img" aria-label="Animated preview: a business card is scanned, the contact details are extracted and saved, and a follow-up message is drafted for you to send.">
      <div className="scan__head" aria-hidden="true">
        <span className="scan__tag">Card scan</span>
        <span className="scan__status"><span className={`dot ${step === 1 ? 'dot--brand' : on(2) ? 'dot--green' : ''}`} />{STATUS[step]}</span>
      </div>

      <div className={`scan__card${step >= 0 ? ' is-in' : ''}`} aria-hidden="true">
        <span className="scan__corner scan__corner--tl" /><span className="scan__corner scan__corner--tr" />
        <span className="scan__corner scan__corner--bl" /><span className="scan__corner scan__corner--br" />
        <div className="scan__paper">
          <div className="scan__brand">ORBIT LABS</div>
          <div className="scan__name">Priya Sharma</div>
          <div className="scan__role">Marketing Head</div>
          <div className="scan__lines"><span>+91 98765 43210</span><span>priya.sharma@orbitlabs.in</span><span>www.orbitlabs.in</span></div>
          <span className="scan__swatch" />
        </div>
        <div className="scan__beam" />
      </div>

      <div className="scan__stage" aria-hidden="true">
        <div className={`scan__skeleton${on(2) ? ' is-off' : ''}`}><i /><i /><i /><i /></div>
        <ul className={`scan__fields${on(2) && step < 4 ? ' is-on' : ''}`}>
          {FIELDS.map(({ icon: Icon, text, strong }, i) => (
            <li key={text} style={{ '--i': i }} className={strong ? 'is-strong' : ''}><Icon /><span>{text}</span></li>
          ))}
        </ul>
        <div className={`scan__draft${step >= 4 ? ' is-on' : ''}`}>
          <div className="scan__draft-label"><Send /> Draft · WhatsApp <em>you review and send</em></div>
          <p>Hi Priya, great meeting you at the expo today. Sharing a quick note on what we discussed. Would a short call this week work?</p>
          <div className="scan__send"><span>Review &amp; send</span></div>
        </div>
      </div>

      <div className={`scan__chips${step >= 3 ? ' is-on' : ''}`} aria-hidden="true">
        <span><Check /> Saved in NoKard</span>
        <span><Table2 /> Row in your Google Sheet</span>
      </div>
      <p className="scan__note" aria-hidden="true"><CheckCheck /> Google sync is optional</p>
    </div>
  )
}
