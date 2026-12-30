import { BatteryFull, Signal, Wifi } from 'lucide-react'
import { useLens } from './Lens'

/** Realistic phone mockup for every real app screenshot. `device`: 'iphone' (dynamic island) or 'samsung' (punch-hole camera).
 *  Pass `children` instead of src to stack several screens (How it works). `width` may be a number (px) or a CSS length. */
export default function PhoneFrame({ src, alt, width = 280, device = 'iphone', priority = false, className = '', style, children }) {
  const { bind, lens } = useLens(96, 2.4)
  const w = typeof width === 'number' ? `${width}px` : width
  return (
    <div className={`phone phone--${device} ${className}`.trim()} style={{ '--w': w, ...style }} {...bind}>
      <div className="phone__body">
        <div className="phone__screen">
          <div className="phone__status" aria-hidden="true">
            <span className="phone__time">9:41</span>
            <span className="phone__cam" />
            <span className="phone__sys"><Signal /><Wifi /><BatteryFull /></span>
          </div>
          <div className="phone__content">
            {children ?? (
              <img src={src} alt={alt} width="720" height="1492" loading={priority ? 'eager' : 'lazy'} decoding="async" {...(priority ? { fetchPriority: 'high' } : {})} />
            )}
          </div>
        </div>
      </div>
      {lens}
    </div>
  )
}
