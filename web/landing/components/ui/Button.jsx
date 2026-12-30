import { ArrowRight, ArrowUpRight, Download } from 'lucide-react'

const ICONS = { download: Download, arrow: ArrowRight, external: ArrowUpRight }

/** All CTAs go through this. `primary` always uses the logo blue. */
export default function Button({ href, variant = 'primary', size, icon, iconPosition = 'start', external, children, className = '', ...rest }) {
  const Icon = icon ? ICONS[icon] : null
  const cls = `btn btn--${variant}${size ? ` btn--${size}` : ''} ${className}`.trim()
  const ext = external ? { target: '_blank', rel: 'noopener noreferrer' } : {}
  const iconEl = Icon ? <Icon aria-hidden="true" className={icon === 'arrow' ? 'btn__arrow' : icon === 'download' ? 'icon-down' : 'icon-ext'} /> : null
  return (
    <a href={href} className={cls} {...ext} {...rest}>
      {iconPosition === 'start' && iconEl}
      {children}
      {iconPosition === 'end' && iconEl}
    </a>
  )
}
