import { ArrowRight, Check, X } from 'lucide-react'
import Reveal from '../ui/Reveal'

const PAIRS = [
  ['Cards stuck in a drawer', 'Every card a saved contact'],
  ['Typing each detail by hand', 'AI reads it from a photo'],
  ['\u201cWho was that again?\u201d', 'Event, tags and notes remembered'],
  ['Follow-ups that slip a week', 'A reminder and an AI draft, ready to send'],
  ['Copying contacts into a sheet', 'Rows added to your own Google Sheet'],
  ['Googling every new contact', 'Ask Nitya researches them for you'],
  ['Hunting by exact keyword', 'Ask in plain words: \u201ccards from Turkey\u201d'],
  ['Duplicates piling up', 'Matches grouped and compared, never auto-merged'],
]

export default function Manifesto() {
  return (
    <section id="why" className="section manifesto" aria-labelledby="why-title">
      <div className="container">
        <Reveal className="section-head">
          <span className="eyebrow">Why NoKard</span>
          <h2 id="why-title">Cards pile up. Your network should not.</h2>
          <p className="lead">A drawer of business cards is not a network. NoKard&apos;s AI turns each card into a saved contact and a follow-up you actually send.</p>
        </Reveal>

        <ul className="pairs" aria-label="Before and after NoKard">
          {PAIRS.map(([before, after], i) => (
            <Reveal as="li" key={before} delay={(i % 4) * 70} className="pairs__row">
              <span className="pairs__before"><X aria-hidden="true" />{before}</span>
              <ArrowRight className="pairs__arrow" aria-hidden="true" />
              <span className="pairs__after"><Check aria-hidden="true" />{after}</span>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
