import { useEffect, useRef, useState } from 'react'
import { Swiper, SwiperSlide } from 'swiper/react'
import { FreeMode } from 'swiper/modules'
import 'swiper/css'
import { ChevronLeft, ChevronRight, Play } from 'lucide-react'
import { TESTIMONIALS } from '../../data/testimonials'
import Reveal from '../ui/Reveal'

function Card({ item, n, playing, onPlay }) {
  const ref = useRef(null)
  const label = `Customer video ${n}`
  useEffect(() => {
    const v = ref.current
    if (!v) return
    if (playing) { v.muted = false; v.currentTime = 0; v.play().catch(() => {}) } else { v.pause() }
  }, [playing])
  return (
    <div className="story">
      <div className="story__media">
        {item.youtube && playing ? (
          <iframe src={`https://www.youtube-nocookie.com/embed/${item.youtube}?autoplay=1&rel=0&playsinline=1`} title={label} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
        ) : item.video ? (
          <video ref={ref} src={`${item.video}#t=0.5`} poster={item.poster} preload="metadata" playsInline muted loop={!playing} controls={playing} aria-label={label} />
        ) : item.poster ? <img src={item.poster} alt="" loading="lazy" /> : null}
        {!playing && (
          <button type="button" className="story__play" onClick={() => onPlay(item.id)} aria-label={`Play ${label}`}>
            <Play aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}

export default function Stories() {
  const sw = useRef(null)
  const [edge, setEdge] = useState({ start: true, end: false })
  const [playing, setPlaying] = useState(null)
  const [off, setOff] = useState(24)
  const wrap = useRef(null)

  // Keep the first card lined up with the page container while the slider itself runs edge to edge.
  useEffect(() => {
    const el = wrap.current
    if (!el) return undefined
    const measure = () => {
      const c = el.querySelector('.container')
      if (!c) return
      const v = Math.max(0, Math.round(c.getBoundingClientRect().left + parseFloat(getComputedStyle(c).paddingLeft)))
      const s = sw.current
      const atStart = !s || s.activeIndex === 0
      setOff(v)
      // Swiper keeps the old translate when the offset changes; re-seat it when the slider is still at the start.
      if (atStart) setTimeout(() => { if (sw.current) { sw.current.update(); sw.current.slideTo(0, 0) } }, 80)
    }
    const raf = requestAnimationFrame(measure)
    window.addEventListener('resize', measure)
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', measure) }
  }, [])

  if (!TESTIMONIALS.length) return null

  const sync = (s) => setEdge({ start: s.isBeginning, end: s.isEnd })
  const go = (dir) => { const s = sw.current; if (s) s.slideTo(Math.max(0, Math.min(s.slides.length - 1, s.activeIndex + dir * 2)), 500) }

  return (
    <section ref={wrap} id="stories" className="section stories" aria-labelledby="stories-title">
      <div className="container">
        <div className="stories__head">
          <Reveal className="section-head">
            <span className="eyebrow">Video stories</span>
            <h2 id="stories-title">Hear it from people who use NoKard</h2>
            <p className="lead">Short videos from professionals who meet people for a living, on how they scan, remember and follow up.</p>
          </Reveal>
          <div className="stories__nav">
            <button type="button" onClick={() => go(-1)} disabled={edge.start} aria-label="Previous videos"><ChevronLeft aria-hidden="true" /></button>
            <button type="button" onClick={() => go(1)} disabled={edge.end} aria-label="Next videos"><ChevronRight aria-hidden="true" /></button>
          </div>
        </div>
      </div>

      <Swiper
        className="stories__track"
        modules={[FreeMode]}
        slidesPerView="auto"
        spaceBetween={20}
        slidesOffsetBefore={off}
        slidesOffsetAfter={off}
        grabCursor
        freeMode={{ enabled: true, momentumRatio: 0.35, momentumVelocityRatio: 0.35, momentumBounce: false }}
        resistanceRatio={0.6}
        touchStartPreventDefault={false}
        onSwiper={(s) => { sw.current = s; sync(s) }}
        onSlideChange={sync}
        onReachBeginning={sync}
        onReachEnd={sync}
        onFromEdge={sync}
        onResize={sync}
        aria-label="Video testimonials"
      >
        {TESTIMONIALS.map((item, i) => (
          <SwiperSlide key={item.id} className="story-slide">
            <Card item={item} n={i + 1} playing={playing === item.id} onPlay={setPlaying} />
          </SwiperSlide>
        ))}
      </Swiper>
    </section>
  )
}
