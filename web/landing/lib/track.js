// Privacy-light click tracking. Does nothing unless an analytics script was injected at build (GA, GTM or Plausible).
function send(name, params) {
  if (typeof window.gtag === 'function') window.gtag('event', name, params)
  else if (Array.isArray(window.dataLayer)) window.dataLayer.push({ event: name, ...params })
  if (typeof window.plausible === 'function') window.plausible(name, { props: params })
}

export function initTracking() {
  const onClick = (e) => {
    const a = e.target.closest && e.target.closest('a[href]')
    if (!a) return
    const href = a.getAttribute('href') || ''
    const label = (a.textContent || '').trim().slice(0, 40)
    if (/play\.google\.com/.test(href)) send('download_click', { store: 'google_play', label })
    else if (/apps\.apple\.com/.test(href)) send('download_click', { store: 'app_store', label })
    else if (a.hasAttribute('target') && /^https?:/.test(href)) send('outbound_click', { url: href, label })
    else if (href.startsWith('#') && href.length > 1) send('section_nav', { section: href.slice(1) })
  }
  document.addEventListener('click', onClick)
  return () => document.removeEventListener('click', onClick)
}
