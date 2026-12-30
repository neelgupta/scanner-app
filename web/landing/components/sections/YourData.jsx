import { Database, FileSpreadsheet, MapPin, MessageCircle, Mail, GitMerge } from 'lucide-react'
import Reveal from '../ui/Reveal'

const POINTS = [
  { icon: Database, title: 'Saved in NoKard first', text: 'Every card is stored on your NoKard account when you save it, so nothing is lost if you have not connected Google.' },
  { icon: FileSpreadsheet, title: 'Your own Sheet and Drive', text: 'Optional. Rows go into a “NoKard” Sheet and photos into a “Card Scanner Photos” folder in your account. NoKard only asks for access to files it creates.' },
  { icon: MessageCircle, title: 'WhatsApp is always sent by you', text: 'NoKard prepares the message and opens WhatsApp. You read it and tap Send.' },
  { icon: Mail, title: 'Gmail only if you want it', text: 'Connect Gmail for template emails. They go from your own address, and you can disconnect any time.' },
  { icon: GitMerge, title: 'No automatic merging', text: 'Duplicates are grouped and compared side by side. You decide what to keep.' },
  { icon: MapPin, title: 'Location only when you choose', text: 'My network is off until you turn it on, works while the app is open, and turning it off deletes your location.' },
]

export default function YourData() {
  return (
    <section id="your-data" className="section data" aria-labelledby="data-title">
      <div className="container">
        <div className="data__panel">
          <Reveal className="data__head">
            <span className="eyebrow data__eyebrow">Your data</span>
            <h2 id="data-title">Your contacts stay under your control</h2>
            <p className="lead">You are trusting an app with the details of people who trusted you with a card. So NoKard keeps the important choices in your hands.</p>
          </Reveal>
          <ul className="data__list">
            {POINTS.map(({ icon: Icon, title, text }, i) => (
              <Reveal as="li" key={title} delay={i * 70}>
                <span className="data__icon"><Icon aria-hidden="true" /></span>
                <div><h3>{title}</h3><p>{text}</p></div>
              </Reveal>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
