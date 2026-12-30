import { useRef } from 'react'

/** Magnifier glass for screenshots. Spread `bind` on the frame root (needs position: relative) and render `lens` inside it.
 *  On mouse hover a round glass follows the pointer and shows the visible screenshot underneath, zoomed in. */
export function useLens(size = 110, zoom = 2.2) {
  const lensRef = useRef(null)

  const hide = () => { if (lensRef.current) lensRef.current.classList.remove('is-on') }

  const onPointerMove = (e) => {
    const lens = lensRef.current
    if (!lens || e.pointerType !== 'mouse') return
    const root = e.currentTarget
    const imgs = document.elementsFromPoint(e.clientX, e.clientY).filter((n) => n.tagName === 'IMG' && root.contains(n) && Number(getComputedStyle(n).opacity) > 0.5)
    const img = imgs[0]
    if (!img || !img.currentSrc) { hide(); return }
    const r = img.getBoundingClientRect()
    const box = root.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    lens.style.left = `${e.clientX - box.left}px`
    lens.style.top = `${e.clientY - box.top}px`
    lens.style.backgroundImage = `url("${img.currentSrc}")`
    lens.style.backgroundSize = `${r.width * zoom}px ${r.height * zoom}px`
    lens.style.backgroundPosition = `${size / 2 - x * zoom}px ${size / 2 - y * zoom}px`
    lens.classList.add('is-on')
  }

  return {
    bind: { onPointerMove, onPointerLeave: hide, onPointerCancel: hide },
    lens: <span ref={lensRef} className="lens" style={{ '--lens': `${size}px` }} aria-hidden="true" />,
  }
}
