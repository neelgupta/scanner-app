// Pure text of the four steps (no asset imports) so build scripts, JSON-LD and llms.txt can reuse it.
export const STEP_COPY = [
  { id: 'photograph', title: 'Photograph the card', body: 'Tap Scan or open the Chat and take a photo of the card, front and back if needed. Keep shooting: cards are read in the background, up to three at a time.' },
  { id: 'read', title: 'AI reads the details', body: 'Name, designation, business, phone numbers, emails, website and address are pulled from the photo, and the contact appears right in the chat with Save, Note, Email and Ask Nitya buttons.' },
  { id: 'save', title: 'Review, tag and save', body: 'Pick the event you are at, add quick tags, a typed or spoken note, and set a lead status. The contact is saved in NoKard and, if you have connected Google, in your own Sheet.' },
  { id: 'follow-up', title: 'AI drafts it, you send it', body: 'AI drafts a WhatsApp or email message. Send it now, or schedule it and let NoKard remind you. Everyone you still need to follow up with sits in one list.' },
]
