import { useEffect, useState } from 'react'
import { STATS } from '../../data/stats'
import { useInViewFlag, usePrefersReducedMotion } from '../../lib/hooks'

const fmt = (n) => n.toLocaleString('en-IN')

function Count({ to, run }) {
  const [v, setV] = useState(to)
  useEffect(() => {
    if (!run) return undefined
    let raf
    const t0 = performance.now()
    const dur = 1400
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur)
      setV(Math.round(to * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [run, to])
  return <>{fmt(v)}</>
}

export default function Stats() {
  const [ref, inView] = useInViewFlag('-15% 0px')
  const reduced = usePrefersReducedMotion()
  const [seen, setSeen] = useState(false)
  if (inView && !seen) setSeen(true)
  if (!STATS.length) return null
  return (
    <section className="stats" aria-label="NoKard in numbers">
      <div ref={ref} className="container">
        <ul className="stats__grid">
          {STATS.map((s) => (
            <li key={s.label} className="stat">
              <p className="stat__value"><Count to={s.value} run={seen && !reduced} />{s.suffix}</p>
              <p className="stat__label">{s.label}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
