import { useLens } from './Lens'

/** Realistic laptop mockup: pass the screen content (images) as children. Screen ratio matches the dashboard shots (1920x1024). */
export default function LaptopFrame({ children, className = '' }) {
  const { bind, lens } = useLens(150, 2)
  return (
    <div className={`laptop ${className}`.trim()} {...bind}>
      <div className="laptop__lid">
        <span className="laptop__cam" aria-hidden="true" />
        <div className="laptop__screen">{children}</div>
      </div>
      {lens}
      <div className="laptop__base" aria-hidden="true"><span /></div>
    </div>
  )
}
