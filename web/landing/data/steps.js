import homeFile from '../assets/generated/screen-home.webp'
const home = homeFile.src
import chatFile from '../assets/generated/screen-chat.webp'
const chat = chatFile.src
import contactFile from '../assets/generated/screen-contact.webp'
const contact = contactFile.src
import followupsFile from '../assets/generated/screen-followups.webp'
const followups = followupsFile.src

import { STEP_COPY } from './steps-copy.js'

const SCREENS = [
  {
    screen: { src: home, alt: 'NoKard home screen with the Scan button, the event cards are saved in and today’s follow-ups' },
  },
  {
    screen: { src: chat, alt: 'NoKard chat screen showing a scanned business card turned into a contact with action buttons' },
  },
  {
    screen: { src: contact, alt: 'NoKard contact screen with call, WhatsApp, email and follow-up buttons, lead status and tags' },
  },
  {
    screen: { src: followups, alt: 'NoKard Follow-ups tab listing people waiting for a follow-up' },
  },
]

export const STEPS = STEP_COPY.map((c, i) => ({ ...c, ...SCREENS[i] }))
