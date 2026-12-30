import chatFile from '../assets/generated/screen-chat.webp'
const chat = chatFile.src
import followupsFile from '../assets/generated/screen-followups.webp'
const followups = followupsFile.src
import contactFile from '../assets/generated/screen-contact.webp'
const contact = contactFile.src
import mycardFile from '../assets/generated/screen-mycard.webp'
const mycard = mycardFile.src

// Only real features. Icons are resolved in the component by name.
export const AUDIENCES = [
  {
    id: 'events',
    tab: 'Events & expos',
    title: 'Come home with organised leads, not a pile of cards.',
    body: 'Choose the event once and keep scanning. Every contact remembers where you met, so the follow-up list is ready before you leave the hall.',
    points: [
      { icon: 'calendar', text: 'Saving-to event on every card, shared across your phones' },
      { icon: 'scan', text: 'Background scanning: keep shooting while cards are read' },
      { icon: 'mic', text: 'Quick tags and spoken notes while the conversation is fresh' },
    ],
    screen: { src: chat, alt: 'NoKard chat with cards being saved under an event' },
  },
  {
    id: 'sales',
    tab: 'Sales & business development',
    title: 'Know exactly who to call today.',
    body: 'Mark leads New, Hot, Warm, Followed up, Quoted or Cold, filter for follow-ups that are due, and send AI-drafted messages without starting from a blank screen.',
    points: [
      { icon: 'flame', text: 'Lead status and tags on every contact' },
      { icon: 'send', text: 'AI-drafted WhatsApp and email follow-ups you review and send' },
      { icon: 'bell', text: 'Scheduled follow-ups with a reminder when they are ready' },
    ],
    screen: { src: followups, alt: 'NoKard Follow-ups tab with people waiting for a follow-up' },
  },
  {
    id: 'founders',
    tab: 'Founders & owners',
    title: 'Walk into the next conversation prepared.',
    body: 'Ask Nitya looks into the person and their company before you reach out, and your contacts live in a Google Sheet you own, ready for whatever you use next.',
    points: [
      { icon: 'sparkles', text: 'Ask Nitya: research on a contact from their website and the web' },
      { icon: 'sheet', text: 'Contacts in your own Google Sheet, photos in your own Drive' },
      { icon: 'mail', text: 'Template emails from your own Gmail, if you want them' },
    ],
    screen: { src: contact, alt: 'NoKard contact screen with the Ask Nitya button' },
  },
  {
    id: 'networking',
    tab: 'Networking groups',
    title: 'Share yours. Collect theirs.',
    body: 'Show your own QR card instead of handing over paper, and add people you meet to your contacts in a tap.',
    points: [
      { icon: 'qr', text: 'My card: a QR that opens your contact page with Save contact' },
      { icon: 'users', text: 'My network: see opted-in NoKard users nearby and message them on WhatsApp' },
      { icon: 'contact', text: 'Save any contact to your phone book' },
    ],
    screen: { src: mycard, alt: 'NoKard My card screen with a QR code' },
  },
]
