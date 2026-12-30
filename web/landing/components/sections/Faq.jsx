import { useEffect, useRef, useState } from 'react'
import { Plus, ScanLine, Smartphone, SendHorizontal, FileSpreadsheet } from 'lucide-react'
import { SITE } from '../../config/site'
import DownloadButton from '../ui/DownloadButton'
import { FAQ } from '../../data/faq'
import Reveal from '../ui/Reveal'

export default function Faq() {
  const [open, setOpen] = useState(0)
  const stick = useRef(null)

  // Sticky panel is centred in the viewport with a computed `top` (no extra spacer), so it ends flush with the list.
  useEffect(() => {
    const el = stick.current
    if (!el) return undefined
    const place = () => {
      const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 72
      el.style.top = `${Math.max(nav + 16, Math.round((window.innerHeight - el.offsetHeight) / 2))}px`
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    window.addEventListener('resize', place)
    return () => { ro.disconnect(); window.removeEventListener('resize', place) }
  }, [])
  return (
    <section id="faq" className="section" aria-labelledby="faq-title">
      <div className="container faq">
        <Reveal className="faq__head">
          <div className="faq__stick" ref={stick}><div className="faq__panel">
            <span className="eyebrow">FAQ</span>
            <h2 id="faq-title">Questions before you download</h2>
            <p className="lead">Straight answers about scanning, your data and how follow-ups work.</p>
            <ul className="faq__facts">
              <li><ScanLine aria-hidden="true" /> {SITE.freeScans} free scans for every new account</li>
              <li><Smartphone aria-hidden="true" /> Works on Android and iPhone</li>
              <li><SendHorizontal aria-hidden="true" /> You review every message, then tap Send</li>
              <li><FileSpreadsheet aria-hidden="true" /> Google Sheets and Drive are optional</li>
            </ul>
            <DownloadButton>Download app</DownloadButton>
          </div></div>
        </Reveal>
        <div className="faq__list">
          {FAQ.map((item, i) => {
            const isOpen = open === i
            return (
              <div key={item.q} className={`faq__item${isOpen ? ' is-open' : ''}`}>
                <h3>
                  <button type="button" id={`faq-q-${i}`} aria-expanded={isOpen} aria-controls={`faq-a-${i}`} onClick={() => setOpen(isOpen ? -1 : i)}>
                    <em className="faq__n" aria-hidden="true">{String(i + 1).padStart(2, '0')}</em>
                    <span>{item.q}</span>
                    <i className="faq__ico" aria-hidden="true"><Plus /></i>
                  </button>
                </h3>
                <div className="faq__a" id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`}>
                  <div><p>{item.a}</p></div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
