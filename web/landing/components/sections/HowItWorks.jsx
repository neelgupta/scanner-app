import { useEffect, useRef, useState } from 'react'
import { STEPS } from '../../data/steps'
import Reveal from '../ui/Reveal'
import PhoneFrame from '../ui/PhoneFrame'

export default function HowItWorks() {
  const [active, setActive] = useState(0)
  const refs = useRef([])

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(Number(e.target.dataset.index))),
      { rootMargin: '-42% 0px -42% 0px' },
    )
    refs.current.forEach((el) => el && io.observe(el))
    return () => io.disconnect()
  }, [])

  return (
    <section id="how-it-works" className="section section--soft how" aria-labelledby="how-title">
      <div className="container how__grid">
        <div className="how__main">
          <Reveal className="section-head how__head">
            <span className="eyebrow">How it works</span>
            <h2 id="how-title">From handshake to follow-up in four steps</h2>
            <p className="lead">AI does the reading, researching and drafting. You make the decisions.</p>
          </Reveal>

          <ol className="how__steps">
            {STEPS.map((s, i) => (
              <li key={s.id} ref={(el) => (refs.current[i] = el)} data-index={i} className={`how__step${active === i ? ' is-active' : ''}${active > i ? ' is-done' : ''}`}>
                <span className="how__num" aria-hidden="true">{i + 1}</span>
                <Reveal className="how__body">
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                  <div className="how__inline-phone"><PhoneFrame src={s.screen.src} alt={s.screen.alt} width={230} /></div>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>

        <div className="how__stage">
          <div className="how__sticky">
            <div className="how__fx" aria-hidden="true">
              <span className="how__ring" /><span className="how__ring" /><span className="how__ring" />
              <span className="how__blob how__blob--a" /><span className="how__blob how__blob--b" />
              <span className="how__dot how__dot--a" /><span className="how__dot how__dot--b" /><span className="how__dot how__dot--c" />
            </div>
            <PhoneFrame className="how__phone" width="clamp(210px, calc((100vh - 170px) / 2.2), 300px)">
              {STEPS.map((s, i) => (
                <img key={s.id} src={s.screen.src} alt={i === active ? s.screen.alt : ''} aria-hidden={i !== active} width="720" height="1492" loading="lazy" decoding="async" className={`how__shot${i === active ? ' is-on' : ''}`} />
              ))}
            </PhoneFrame>
          </div>
        </div>
      </div>
    </section>
  )
}
