/** Scroll-in entrance. CSS-driven (see styles/ui.css) so pre-rendered HTML is fully visible without JS. */
export default function Reveal({ as: Tag = 'div', delay = 0, scale = false, className = '', style, children, ...rest }) {
  return (
    <Tag className={`reveal${scale ? ' reveal--scale' : ''} ${className}`.trim()} style={{ '--d': delay, ...style }} {...rest}>
      {children}
    </Tag>
  )
}
