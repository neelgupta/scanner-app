import { SITE } from '../../config/site'
import { usePlatform } from '../../lib/platform'
import Button from './Button'

/**
 * The one "Download app" CTA. iPhone/iPad -> App Store, everything else (Android, desktop, no-JS,
 * prerendered HTML) -> Google Play. Links come from config/stores.js only.
 */
export default function DownloadButton({ children = 'Download app', ...props }) {
  const platform = usePlatform()
  const href = platform === 'ios' ? SITE.stores.ios : SITE.stores.android
  return <Button href={href} icon="download" external {...props}>{children}</Button>
}
