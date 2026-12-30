import { Star } from 'lucide-react'
import { REVIEWS } from '../../data/reviews'
import Reveal from '../ui/Reveal'

const initials = (n) => n.split(' ').map((w) => w[0]).slice(0, 2).join('')

function Card({ r }) {
  return (
    <li className="review">
      <div className="review__stars" aria-hidden="true">{Array.from({ length: 5 }, (_, i) => <Star key={i} />)}</div>
      <p className="review__text">{r.text}</p>
      <div className="review__who">
        <span className="review__avatar" aria-hidden="true">{initials(r.name)}</span>
        <p><strong>{r.name}</strong><span>{r.role}</span></p>
      </div>
    </li>
  )
}

function Row({ items, reverse }) {
  return (
    <div className={`reviews__row${reverse ? ' is-reverse' : ''}`}>
      <ul className="reviews__track">
        {items.map((r) => <Card key={r.name} r={r} />)}
        {items.map((r) => <span key={`d-${r.name}`} className="reviews__dup" aria-hidden="true"><Card r={r} /></span>)}
      </ul>
    </div>
  )
}

export default function Reviews() {
  if (!REVIEWS.length) return null
  const half = Math.ceil(REVIEWS.length / 2)
  return (
    <section id="reviews" className="section reviews" aria-labelledby="reviews-title">
      <div className="container">
        <Reveal className="section-head section-head--center">
          <span className="eyebrow">Reviews</span>
          <h2 id="reviews-title">What people say about NoKard</h2>
          <p className="lead">From founders, sales teams and event organisers who turned a stack of cards into real follow-ups.</p>
        </Reveal>
      </div>
      <div className="reviews__rows">
        <Row items={REVIEWS.slice(0, half)} />
        <Row items={REVIEWS.slice(half)} reverse />
      </div>
    </section>
  )
}
