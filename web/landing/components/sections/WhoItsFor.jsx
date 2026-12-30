import { Bell, CalendarDays, Contact, Flame, Mail, Mic, QrCode, ScanLine, Send, Sparkles, Table2, Users } from 'lucide-react'
import { AUDIENCES } from '../../data/audiences'
import Reveal from '../ui/Reveal'
import PhoneFrame from '../ui/PhoneFrame'

const ICONS = { calendar: CalendarDays, scan: ScanLine, mic: Mic, flame: Flame, send: Send, bell: Bell, sparkles: Sparkles, sheet: Table2, mail: Mail, qr: QrCode, users: Users, contact: Contact }

/** Every audience is visible at once (no tabs to click). */
export default function WhoItsFor() {
  return (
    <section id="who-its-for" className="section section--soft" aria-labelledby="who-title">
      <div className="container">
        <Reveal className="section-head">
          <span className="eyebrow">Who it is for</span>
          <h2 id="who-title">Made for people who network and meet people</h2>
          <p className="lead">If your work runs on conversations, and a lot of them end with a business card, NoKard fits in.</p>
        </Reveal>

        <ul className="who">
          {AUDIENCES.map((a, i) => (
            <Reveal as="li" key={a.id} delay={(i % 2) * 90} className="who__card">
              <div className="who__text">
                <span className="who__tag">{a.tab}</span>
                <h3>{a.title}</h3>
                <p>{a.body}</p>
                <ul className="who__points">
                  {a.points.map((p) => {
                    const Icon = ICONS[p.icon]
                    return <li key={p.text}><Icon aria-hidden="true" /><span>{p.text}</span></li>
                  })}
                </ul>
              </div>
              <div className="who__phone"><PhoneFrame src={a.screen.src} alt={a.screen.alt} width="var(--who-phone, 188px)" device={i % 2 ? 'samsung' : 'iphone'} /></div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
