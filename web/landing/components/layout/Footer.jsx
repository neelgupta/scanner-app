import { ArrowUp } from 'lucide-react'
import footerLogoFile from '../../assets/brand/nokard-footer.svg'
const footerLogo = footerLogoFile.src
import { SITE, BLOG } from '../../config/site'
import { usePlatform } from '../../lib/platform'

export default function Footer() {
  const platform = usePlatform()
  return (
    <footer className="footer">
      <div className="footer__glow" aria-hidden="true" />
      <div className="container">
        <div className="footer__cta">
          <div>
            <p className="footer__title">{SITE.tagline}</p>
            <p className="footer__lead">AI reads the card, researches the person and drafts the follow-up. You just show up and send it.</p>
          </div>
          <div className="footer__actions">
            <div className="footer__stores">
              <a className={`footer__store${platform === 'ios' ? '' : ' is-primary'}`} href={SITE.stores.android} target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#00D7FE" d="M3.6 2.3 13.4 12 3.6 21.7a1.6 1.6 0 0 1-.6-1.3V3.6c0-.5.2-1 .6-1.3Z"/><path fill="#FFCE00" d="m17 8.4 3.5 2c1.2.7 1.2 2.5 0 3.2l-3.5 2-3.3-3.6L17 8.4Z"/><path fill="#00F076" d="M3.6 2.3c.4-.3 1-.4 1.5-.1L17 8.4l-3.6 3.6L3.6 2.3Z"/><path fill="#FF3A44" d="m13.4 12 3.6 3.6L5.100 21.800c-.5.3-1.100.2-1.500-.1l9.800-9.700Z"/></svg><span><small>Get it on</small>Google Play</span></a>
              <a className={`footer__store${platform === 'ios' ? ' is-primary' : ''}`} href={SITE.stores.ios} target="_blank" rel="noopener noreferrer"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M16.4 12.6c0-2.4 2-3.5 2.100-3.600-1.200-1.700-3-1.900-3.600-1.900-1.500-.2-3 .9-3.800.9s-2-.9-3.200-.9c-1.700 0-3.200 1-4.100 2.500-1.700 3-.4 7.400 1.300 9.800.8 1.200 1.800 2.500 3.100 2.500 1.200-.1 1.700-.8 3.200-.8s1.900.8 3.200.8 2.200-1.200 3-2.400c1-1.400 1.400-2.700 1.400-2.800-.1 0-2.600-1-2.600-4.100ZM14 5.400c.7-.8 1.100-1.900 1-3-1 0-2.100.7-2.800 1.500-.6.700-1.200 1.800-1 2.900 1.100.1 2.100-.6 2.800-1.400Z"/></svg><span><small>Download on the</small>App Store</span></a>
            </div>
          </div>
        </div>

        <div className="footer__row">
          <img className="footer__logo" src={footerLogo} alt="NoKard" width="214" height="55" loading="lazy" />
          <div className="footer__links">
            {BLOG.enabled && (
              <a href={BLOG.href} {...(BLOG.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>Blog</a>
            )}
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="#top">Back to top <ArrowUp aria-hidden="true" /></a>
          </div>
        </div>
      </div>

      <div className="footer__word" aria-hidden="true">nokard</div>
      <p className="footer__copy">© {new Date().getFullYear()} NoKard. All rights reserved.</p>
    </footer>
  )
}
