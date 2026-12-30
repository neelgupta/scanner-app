import { useEffect, useState } from 'react'
import { AnimatePresence } from 'motion/react'
import * as m from 'motion/react-m'
import { Menu, X } from 'lucide-react'
import markUrlFile from '../../assets/brand/nokard-lockup.svg'
const markUrl = markUrlFile.src
import { SITE, BLOG } from '../../config/site'
import { NAV_LINKS, SECTION_IDS } from '../../data/nav'
import { useActiveSection } from '../../lib/hooks'
import DownloadButton from '../ui/DownloadButton'

const blogProps = BLOG.external ? { target: '_blank', rel: 'noopener noreferrer' } : {}

export default function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const active = useActiveSection(SECTION_IDS)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [open])

  const close = () => setOpen(false)

  return (
    <header className={`nav${scrolled ? ' nav--scrolled' : ''}${open ? ' nav--open' : ''}`}>
      <div className="container nav__inner">
        <a href="#top" className="nav__logo" aria-label="NoKard home" onClick={close}>
          <img src={markUrl} alt="NoKard" width="125" height="32" />
        </a>

        <nav className="nav__links" aria-label="Primary">
          {NAV_LINKS.map((l) => (
            <a key={l.id} href={`#${l.id}`} className={`nav__link${active === l.id ? ' is-active' : ''}`}>
              {l.label}
            </a>
          ))}
          {BLOG.enabled && (
            <a href={BLOG.href} className="nav__link nav__link--ext" {...blogProps}>
              Blog
            </a>
          )}
        </nav>

        <div className="nav__cta">
          <DownloadButton size="sm" />
        </div>

        <button className="nav__toggle" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen((o) => !o)}>
          {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </button>
      </div>

      <AnimatePresence>
        {open && (
          <m.div id="mobile-menu" className="nav__sheet" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
            <nav aria-label="Mobile">
              {NAV_LINKS.map((l) => (
                <a key={l.id} href={`#${l.id}`} onClick={close} className={active === l.id ? 'is-active' : ''}>{l.label}</a>
              ))}
              {BLOG.enabled && (
                <a href={BLOG.href} onClick={close} {...blogProps}>
                  Blog
                </a>
              )}
            </nav>
            <DownloadButton className="nav__sheet-cta" onClick={close} />
            <p className="nav__sheet-note">AI business card scanner &amp; networking app · {SITE.freeScans} free scans for new accounts</p>
          </m.div>
        )}
      </AnimatePresence>
    </header>
  )
}
