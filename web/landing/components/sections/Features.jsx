import { Copy, Mic, ScanLine, UserPlus } from 'lucide-react'
import Reveal from '../ui/Reveal'
import PhoneFrame from '../ui/PhoneFrame'
import followupsFile from '../../assets/generated/screen-followups.webp'
const followups = followupsFile.src
import templatesFile from '../../assets/generated/screen-templates.webp'
const templates = templatesFile.src
import mycardFile from '../../assets/generated/screen-mycard.webp'
const mycard = mycardFile.src
import { SheetDemo, NityaDemo, SearchDemo, EventsDemo, NetworkDemo } from './FeatureDemos'

function Tile({ id, span, delay = 0, children }) {
  return (
    <Reveal as="article" className={`tile tile--${id} span-${span}`} delay={delay} aria-labelledby={`f-${id}`}>
      {children}
    </Reveal>
  )
}

export default function Features() {
  return (
    <section id="features" className="section" aria-labelledby="features-title">
      <div className="container">
        <Reveal className="section-head">
          <span className="eyebrow">Features</span>
          <h2 id="features-title">Everything your networking needs after the scan</h2>
          <p className="lead">Reading the card is the easy part. NoKard is built for what comes next: organising, remembering and following up.</p>
        </Reveal>

        <div className="bento">
          <Tile id="sheet" span={7}>
            <h3 id="f-sheet">Your own Google Sheet, filled in for you</h3>
            <p>Connect Google and every saved card becomes a row in a Sheet you own, with the card photo in your own Drive. It is optional, and cards are always saved in NoKard first.</p>
            <SheetDemo />
          </Tile>

          <Tile id="nitya" span={5} delay={80}>
            <h3 id="f-nitya">Ask Nitya: AI research before you reach out</h3>
            <p>An AI assistant for one contact. It reads the company website and searches the web to tell you who they are and how to approach them.</p>
            <NityaDemo />
          </Tile>

          <Tile id="search" span={5}>
            <h3 id="f-search">AI search that understands plain words</h3>
            <p>Type a name, company or note and results appear instantly on your phone. Or ask in plain words, like “cards from Turkey”. Only your sentence is sent for AI search, never your contacts.</p>
            <SearchDemo />
          </Tile>

          <Tile id="followups" span={7} delay={80}>
            <div className="tile__text">
              <h3 id="f-followups">AI-drafted follow-ups you will actually send</h3>
              <p>AI drafts a WhatsApp or email message from what you know about the person. Review it, then send now or schedule it. NoKard reminds you when it is time, and you tap Send.</p>
              <ul className="ticks"><li>Drafts use role, business, event and your notes</li><li>One list of everyone waiting for a follow-up</li></ul>
            </div>
            <div className="tile__phone"><PhoneFrame src={followups} alt="NoKard Follow-ups tab: people waiting for a follow-up" width="var(--tile-phone, 176px)" /></div>
          </Tile>

          <Tile id="templates" span={7}>
            <div className="tile__text">
              <h3 id="f-templates">Template emails from your own Gmail</h3>
              <p>Keep up to five templates. When you save a card with an email address, the matching template goes out from your Gmail: automatically, at a time you choose, or only when you tap Email.</p>
              <ul className="ticks"><li>A different template for each event</li><li>Link buttons with a Clicks report</li></ul>
            </div>
            <div className="tile__phone"><PhoneFrame src={templates} alt="NoKard Email templates screen showing Gmail connected and an active template" width="var(--tile-phone, 176px)" device="samsung" /></div>
          </Tile>

          <Tile id="events" span={5} delay={80}>
            <h3 id="f-events">Events, tags and lead status</h3>
            <p>Choose the event you are at and every card is filed under it. Mark contacts New, Hot, Warm, Followed up, Quoted or Cold, and filter for what needs attention.</p>
            <EventsDemo />
          </Tile>

          <Tile id="mycard" span={5}>
            <div className="tile__text">
              <h3 id="f-mycard">Share your own card with a QR</h3>
              <p>Nothing to print. They scan your QR, your contact page opens, and Save contact adds you to their phone. Your details travel inside the link.</p>
            </div>
            <div className="tile__phone tile__phone--center"><PhoneFrame src={mycard} alt="NoKard My card screen with a personal QR code" width="var(--tile-phone, 176px)" /></div>
          </Tile>

          <Tile id="network" span={7} delay={80}>
            <div className="tile__text">
              <h3 id="f-network">See who is nearby with My network</h3>
              <p>Opt in and see other NoKard users within 1 to 30 km, then send a note on WhatsApp. Your location is shared only while the app is open, and turning it off deletes it.</p>
              <NetworkDemo />
            </div>
            <div className="radar" aria-hidden="true"><span /><span /><span /><i /></div>
          </Tile>
        </div>

        <Reveal as="ul" className="also" aria-label="Also included">
          <li><Copy aria-hidden="true" /><div><h3>Duplicate detection</h3><p>Cards sharing an email or phone are grouped and compared side by side. Nothing is merged automatically.</p></div></li>
          <li><ScanLine aria-hidden="true" /><div><h3>Both sides of the card</h3><p>Add the back when you scan, or scan it later from the contact.</p></div></li>
          <li><Mic aria-hidden="true" /><div><h3>Typed or spoken notes</h3><p>Capture the conversation while you remember it.</p></div></li>
          <li><UserPlus aria-hidden="true" /><div><h3>Save to phone contacts</h3><p>Open your phone&apos;s New contact screen, pre-filled.</p></div></li>
        </Reveal>
      </div>
    </section>
  )
}
