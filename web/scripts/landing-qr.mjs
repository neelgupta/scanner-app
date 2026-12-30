// Writes the two store QR codes (Android + iPhone) from the same URLs the buttons use.
// Run `npm run landing` after changing a store link; the output is committed.
import QRCode from 'qrcode'
import { mkdir, writeFile } from 'node:fs/promises'
import { getStoreUrls } from '../landing/config/stores.js'

const stores = getStoreUrls(process.env)
const out = 'landing/assets/generated'
await mkdir(out, { recursive: true })

for (const [key, url] of Object.entries(stores)) {
  const svg = await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0E0E10', light: '#0000' } })
  await writeFile(`${out}/qr-${key}.svg`, svg)
}
console.log(`qr: android -> ${stores.android}\nqr: ios -> ${stores.ios}`)
