import { useEffect, useRef, useState } from 'react'
import { useScroll, useTransform } from 'motion/react'
import * as m from 'motion/react-m'
import { Globe, MonitorSmartphone } from 'lucide-react'
import d1File from '../../assets/generated/dashboard-1.webp'
const d1 = d1File.src
import d2File from '../../assets/generated/dashboard-2.webp'
const d2 = d2File.src
import d3File from '../../assets/generated/dashboard-3.webp'
const d3 = d3File.src
import appHomeFile from '../../assets/generated/screen-home.webp'
const appHome = appHomeFile.src
import { useInViewFlag } from '../../lib/hooks'
import Reveal from '../ui/Reveal'
import PhoneFrame from '../ui/PhoneFrame'
import LaptopFrame from '../ui/LaptopFrame'

const SHOTS = [d1, d2, d3]
const DELAY = 4200

export default function Dashboard() {
  const [ref, inView] = useInViewFlag('0px')
  const stage = useRef(null)
  const [active, setActive] = useState(0)

  // Crossfade autoplay: a gentle fade, so it also runs for visitors with reduced-motion on.
  useEffect(() => {
    if (!inView) return undefined
    const id = setTimeout(() => setActive((a) => (a + 1) % SHOTS.length), DELAY)
    return () => clearTimeout(id)
  }, [inView, active])

  const { scrollYProgress } = useScroll({ target: stage, offset: ['start end', 'end start'] })
  const phoneY = useTransform(scrollYProgress, [0, 1], [40, -60])
  const frameY = useTransform(scrollYProgress, [0, 1], [20, -20])

  return (
    <section id="dashboard" className="section section--soft dash" aria-labelledby="dash-title">
      <div className="dash__bg" aria-hidden="true" />
      <div className="container">
        <Reveal className="section-head section-head--center">
          <span className="eyebrow">Web dashboard</span>
          <h2 id="dash-title">NoKard on the web, too</h2>
          <p className="lead">Your NoKard account is not limited to your phone. Open the web dashboard from any browser and manage everything on a bigger screen, alongside the app.</p>
        </Reveal>

        <div ref={stage} className="dash__stage">
          <m.div ref={ref} style={{ y: frameY }} className="dash__frame">
            <LaptopFrame>
              <div className="dash__screens">
                {SHOTS.map((src, i) => (
                  <img key={src} src={src} alt={i === active ? 'The NoKard web dashboard' : ''} aria-hidden={i !== active} className={i === active ? 'is-active' : ''} width="1920" height="1024" loading="lazy" decoding="async" />
                ))}
              </div>
            </LaptopFrame>
          </m.div>

          <m.div style={{ y: phoneY }} className="dash__phone" aria-hidden="true">
            <PhoneFrame src={appHome} alt="" width="var(--dash-phone, clamp(110px, 13vw, 200px))" />
          </m.div>

          <div className="dash__chip dash__chip--a"><Globe aria-hidden="true" /> Works in any browser</div>
          <div className="dash__chip dash__chip--b"><MonitorSmartphone aria-hidden="true" /> App and web, one account</div>
        </div>
      </div>
    </section>
  )
}
