import { useRef } from 'react'
import { useScroll, useTransform } from 'motion/react'
import * as m from 'motion/react-m'
import { FileSpreadsheet, MessageCircle, Sparkles } from 'lucide-react'
import { SITE } from '../../config/site'
import DownloadButton from '../ui/DownloadButton'
import Button from '../ui/Button'
import Reveal from '../ui/Reveal'
import HeroPhone from './HeroPhone'
import ScanDemo from './ScanDemo'
import NetworkBg from './NetworkBg'

export default function Hero() {
  const ref = useRef(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] })
  const y = useTransform(scrollYProgress, [0, 1], [0, 48])

  return (
    <section id="top" ref={ref} className="hero" aria-labelledby="hero-title">
      <NetworkBg />
      <div className="container hero__grid">
        <div className="hero__copy">
          <Reveal as="p" className="eyebrow">AI networking &amp; card scanner</Reveal>
          <Reveal as="h1" id="hero-title" delay={70}>
            <span>AI reads the card.</span> <span>Researches the person.</span> <span className="accent">Grows your network.</span>
          </Reveal>
          <Reveal as="p" className="lead hero__lead" delay={140}>
            Photograph a card and NoKard&apos;s AI does the busywork: it fills in the contact, looks up who you are meeting with Ask Nitya and writes the WhatsApp or email follow-up, so your network keeps growing. You review it and tap Send.
          </Reveal>
          <Reveal className="hero__cta" delay={210}>
            <DownloadButton>Download app</DownloadButton>
            <Button href="#how-it-works" variant="secondary" icon="arrow" iconPosition="end">See how it works</Button>
          </Reveal>
          <Reveal as="p" className="hero__micro" delay={270}>
            <strong>{SITE.freeScans} free scans</strong> for every new account.
          </Reveal>
          <Reveal as="ul" className="hero__tools" delay={330} aria-label="Highlights">
            <li><Sparkles aria-hidden="true" /> Review, then send</li>
            <li><FileSpreadsheet aria-hidden="true" /> Google Sheets</li>
            <li><MessageCircle aria-hidden="true" /> WhatsApp &amp; email</li>
          </Reveal>
        </div>

        <Reveal className="hero__visual" delay={120} scale>
          <div className="hero__halo" aria-hidden="true" />
          <m.div className="hero__phone" style={{ y }}>
            <HeroPhone />
          </m.div>
          <div className="hero__scan"><ScanDemo /></div>
        </Reveal>
      </div>
    </section>
  )
}
