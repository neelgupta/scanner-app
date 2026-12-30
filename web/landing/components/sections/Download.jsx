import { SITE } from '../../config/site'
import qrAndroidFile from '../../assets/generated/qr-android.svg'
const qrAndroid = qrAndroidFile.src
import qrIosFile from '../../assets/generated/qr-ios.svg'
const qrIos = qrIosFile.src
import contactsFile from '../../assets/generated/screen-contacts.webp'
const contacts = contactsFile.src
import homeFile from '../../assets/generated/screen-home.webp'
const home = homeFile.src
import DownloadButton from '../ui/DownloadButton'
import Reveal from '../ui/Reveal'
import PhoneFrame from '../ui/PhoneFrame'

const QRS = [
  { key: 'android', src: qrAndroid, title: 'Android', store: 'Google Play', url: SITE.stores.android },
  { key: 'ios', src: qrIos, title: 'iPhone', store: 'App Store', url: SITE.stores.ios },
]

/** Scan-to-download card that overlaps its own device: half on the phone, half outside it. */
function QrCard({ q }) {
  return (
    <a className="download__qr" href={q.url} target="_blank" rel="noopener noreferrer" aria-label={`Open NoKard on ${q.store}`}>
      <img src={q.src} alt={`QR code for NoKard on ${q.store} (${q.title})`} width="132" height="132" loading="lazy" />
      <strong>{q.title}</strong>
      <span>{q.store}</span>
    </a>
  )
}

export default function Download() {
  return (
    <section id="download" className="section download" aria-labelledby="download-title">
      <div className="container">
        <Reveal className="download__card" scale>
          <div className="download__text">
            <span className="eyebrow download__eyebrow">Download NoKard</span>
            <h2 id="download-title">Your next valuable connection deserves more than a business card</h2>
            <p className="download__lead">Get the app and scan your first card. Your first {SITE.freeScans} scans are free.</p>
            <div className="download__actions">
              <DownloadButton variant="on-brand">Download app</DownloadButton>
            </div>
          </div>

          <div className="download__phones">
            <div className="download__dev download__dev--ios">
              <PhoneFrame className="download__phone download__phone--back" src={home} alt="" width="var(--dl-back, clamp(150px, 14vw, 205px))" />
              <QrCard q={QRS[1]} />
            </div>
            <div className="download__dev download__dev--android">
              <PhoneFrame className="download__phone download__phone--front" device="samsung" src={contacts} alt="" width="var(--dl-front, clamp(160px, 15vw, 220px))" />
              <QrCard q={QRS[0]} />
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  )
}
