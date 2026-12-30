import { BLOG } from '../../config/site'
import markFile from '../../assets/brand/nokard-icon.svg'
const mark = markFile.src
import Button from '../ui/Button'
import Reveal from '../ui/Reveal'

const TOPICS = ['Networking tips', 'Event follow-ups', 'Business cards', 'Lead tracking', 'WhatsApp outreach', 'Staying organised']

/** Single editorial banner pointing to the separate WordPress blog (no fake posts). */
export default function BlogBanner() {
  if (!BLOG.enabled) return null
  return (
    <section id="blog" className="section section--soft blog" aria-labelledby="blog-title">
      <div className="container">
        <Reveal className="blog__panel">
          <div className="blog__text">
            <span className="eyebrow">The NoKard blog</span>
            <h2 id="blog-title">Guides for turning contacts into relationships</h2>
            <p className="lead">Practical reading on networking, event follow-ups and getting more from every person you meet.</p>
          </div>
          <ul className="blog__topics" aria-label="Blog topics">
            {TOPICS.map((t) => <li key={t}>{t}</li>)}
          </ul>
          <div className="blog__cta">
            <img className="blog__mark" src={mark} alt="" aria-hidden="true" width="84" height="90" loading="lazy" />
            <Button href={BLOG.href} external={BLOG.external} icon="external" iconPosition="end">Visit the blog</Button>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
