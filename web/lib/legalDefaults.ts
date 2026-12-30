/**
 * The starting text of the Terms & Conditions and Privacy Policy, written for what NoKard actually does (scanning
 * cards with AI, the user's own Google Sheet / Drive / Gmail, follow-ups, Ask Nitya, My network, plans by Razorpay).
 * Shown until an admin saves their own version in Legal pages. {{company}}, {{contact}} and {{free_scans}} are filled
 * in when the page is shown (see fillLegalTokens).
 */
import type { LegalKey } from "./legal";

/** When this text was last changed: the "Last updated" date until an admin saves their own. */
export const DEFAULTS_UPDATED = "2026-12-30T00:00:00.000Z";

const TERMS = `
<p>These Terms &amp; Conditions ("Terms") govern your use of the NoKard mobile app, the NoKard web panel and related services (together, the "Service"), provided by {{company}} ("we", "us", "our"). By creating an account, logging in or using the Service, you agree to these Terms and to our <a href="/privacy">Privacy Policy</a>. If you do not agree, please do not use the Service.</p>

<h2>1. The Service</h2>
<p>NoKard helps you turn business cards into contacts and follow up with them. With NoKard you can:</p>
<ul>
<li>photograph business cards and have their details read automatically using artificial intelligence (AI);</li>
<li>save contacts to your NoKard account and, if you connect it, to a Google Sheet and Google Drive folder in your own Google account;</li>
<li>draft follow-up messages with AI, send them through WhatsApp or email, and schedule reminders;</li>
<li>send email templates to your new contacts from your own Gmail account, automatically or when you choose;</li>
<li>ask our AI assistant, Nitya, to research a contact's company and role using public information on the web;</li>
<li>share a digital "My card" link, organise contacts by event, and, if you turn it on, see other NoKard users near you ("My network").</li>
</ul>
<p>We may add, change or remove features from time to time.</p>

<h2>2. Eligibility and your account</h2>
<ul>
<li>You must be at least 18 years old and able to enter into a binding contract to use the Service.</li>
<li>You may sign up with a username, email address, mobile number and password, or with your Google account. The information you give us must be accurate and kept up to date.</li>
<li>You are responsible for keeping your password safe and for everything done through your account. Tell us straight away if you think someone else has used it.</li>
<li>If your organisation gave you an account or a role in the web panel, your organisation's administrators may be able to see and manage your account and the data in it.</li>
</ul>

<p>{{plans}}</p>
<h2>3. Free scans, plans and payments</h2>
<ul>
<li>Every new account gets a limited number of free card scans (currently {{free_scans}}). After that, you need a paid plan to keep scanning.</li>
<li>Each plan's price, validity period and features are shown in the app before you buy. Prices are in Indian Rupees and Goods and Services Tax (GST) is added as shown. A GST invoice is issued for every purchase.</li>
<li>Plans described as "unlimited" are subject to a fair-use limit, which is shown with the plan. We may contact you, or limit use, if an account's use is far above normal personal or business use.</li>
<li>Payments are processed by Razorpay. We do not receive or store your full card, UPI or bank details. Your payment is also subject to Razorpay's terms.</li>
<li>Plans do not renew automatically. Buying a plan again adds its validity to your current plan.</li>
<li>Payments are non-refundable once a plan has started, except where the law requires a refund or where we were unable to provide the Service you paid for. If you were charged twice or charged in error, contact us and we will refund the extra amount.</li>
<li>We may change plan prices or features. Changes do not affect a plan you have already bought, for the rest of its validity.</li>
</ul>
<p>{{/plans}}</p>

<h2>4. Contacts and data you add</h2>
<ul>
<li>You own the card photos, contact details, notes and other content you add to NoKard ("Your Content"). You give us permission to store, process and display Your Content only as needed to provide the Service to you, as described in our <a href="/privacy">Privacy Policy</a>.</li>
<li>Business cards contain personal data about other people. You are responsible for collecting and using that data lawfully, including under India's Digital Personal Data Protection Act, 2023 and any other law that applies to you. Only scan cards that were given to you or that you are otherwise allowed to use.</li>
<li>You must not upload content that is unlawful, that infringes anyone's rights, or that contains malware.</li>
</ul>

<h2>5. Email, WhatsApp and messages to your contacts</h2>
<ul>
<li>Emails sent through your connected Gmail account are sent in your name and from your address. You are responsible for their content and for having the right to send them.</li>
<li>You must not use NoKard to send spam, bulk unsolicited messages, misleading content, or messages that break the law or Google's or WhatsApp's rules. Include an easy way for people to ask you to stop contacting them, and respect those requests.</li>
<li>Links in template emails pass through our server so you can see who clicked them.</li>
<li>WhatsApp messages are opened in WhatsApp for you to send yourself. NoKard does not send WhatsApp messages on its own.</li>
</ul>

<h2>6. AI features</h2>
<ul>
<li>Card reading, message drafts, plain-language search and Ask Nitya use AI services from third parties (such as OpenAI, Google and Microsoft).</li>
<li>AI can make mistakes. Details read from a card may be wrong or incomplete, and research from Ask Nitya may be outdated or inaccurate. Check important information before you rely on it or send a message.</li>
<li>Ask Nitya's answers are for general information only and are not professional, legal, financial or investment advice.</li>
</ul>

<h2>7. Google services</h2>
<p>If you connect Google, NoKard can create and update its own Sheet and files in your Google Drive, and send emails from your Gmail when you ask it to. You can disconnect Google at any time in the app or from your Google Account's security settings. Your use of Google services is also subject to Google's terms. Our use of data from Google is described in our <a href="/privacy">Privacy Policy</a>.</p>

<h2>8. My card and My network</h2>
<ul>
<li>Anyone you share your "My card" link with can see the details on your card.</li>
<li>"My network" is off unless you turn it on. While it is on, other users who have also turned it on can see your name, phone number and approximate location when they are within the distance they choose. Turn it off at any time to stop sharing.</li>
<li>Be respectful when contacting people you find through My network. Harassment or misuse will lead to your account being suspended.</li>
</ul>

<h2>9. Acceptable use</h2>
<p>You agree not to:</p>
<ul>
<li>use the Service for anything unlawful, fraudulent or harmful;</li>
<li>try to access other users' accounts or data, or parts of the Service you are not allowed to use;</li>
<li>copy, scrape, resell or reverse engineer the Service, or use it to build a competing product;</li>
<li>overload, disrupt or interfere with the Service or its security, or get around its limits{{plans}} (including free-scan and fair-use limits){{/plans}};</li>
<li>impersonate anyone or misrepresent who you are.</li>
</ul>

<h2>10. Our intellectual property</h2>
<p>The NoKard app, web panel, name, logo, designs and software belong to {{company}} or its licensors. We give you a personal, non-exclusive, non-transferable right to use the Service while your account is active and you follow these Terms. Nothing in these Terms transfers our intellectual property to you.</p>

<h2>11. Suspension and closing your account</h2>
<ul>
<li>You can stop using the Service at any time. You can delete your account in the app under <strong>Profile → Delete account</strong>. This permanently erases your account and its data, as described in our <a href="/privacy">Privacy Policy</a>, and cannot be undone.{{plans}} Any time left on a plan is lost and is not refunded.{{/plans}} You can also ask us to delete it using the details below.</li>
<li>We may suspend or close your account if you break these Terms, if your use puts the Service or other people at risk, or if the law requires it. Where reasonable, we will tell you first.</li>
<li>Data saved in your own Google Sheet, Google Drive or phone stays in your control even after your NoKard account is closed.</li>
</ul>

<h2>12. Service availability and disclaimers</h2>
<p>We work to keep NoKard running smoothly, but the Service is provided "as is" and "as available". We do not promise that it will always be available, error-free or secure, or that AI results will be accurate. Keep your own copies of important information. NoKard depends on third-party services (such as Google, AI providers,{{plans}} Razorpay{{/plans}} and WhatsApp), and we are not responsible for their availability or actions.</p>

<h2>13. Limitation of liability</h2>
<p>To the extent the law allows, {{company}} will not be liable for any indirect, incidental, special or consequential loss, or for loss of profits, business, data or goodwill, arising from your use of the Service.{{plans}} Our total liability for any claim relating to the Service is limited to the amount you paid us in the 12 months before the claim arose.{{/plans}} Nothing in these Terms limits liability that cannot be limited by law.</p>

<h2>14. Indemnity</h2>
<p>You agree to compensate {{company}} for claims, losses and costs caused by Your Content, the messages you send through the Service, or your breach of these Terms or of the law.</p>

<h2>15. Changes to these Terms</h2>
<p>We may update these Terms from time to time. The date at the top of this page shows when they last changed. If a change is significant, we will let you know in the app or by email. If you keep using the Service after a change, you accept the updated Terms.</p>

<h2>16. Governing law</h2>
<p>These Terms are governed by the laws of India. Any dispute will be subject to the exclusive jurisdiction of the courts with jurisdiction over our registered office in India.</p>

<h2>17. Contact us</h2>
<p>Questions, complaints or requests about these Terms can be sent to:</p>
{{contact}}
`;

const PRIVACY = `
<p>This Privacy Policy explains how {{company}} ("we", "us", "our") collects, uses, shares and protects personal data when you use the NoKard mobile app, the NoKard web panel and related services (the "Service"). It should be read together with our <a href="/terms">Terms &amp; Conditions</a>.</p>

<h2>1. Data we collect</h2>
<h3>Your account</h3>
<ul>
<li>Your username, name, email address, mobile number and profile photo.</li>
<li>Your password, stored only in a scrambled (hashed) form that we cannot read.</li>
<li>If you sign in with Google: your Google account's name, email address and Google account ID.</li>
</ul>
<h3>Business cards and contacts</h3>
<ul>
<li>Photos of the cards you scan (front and back) and the details read from them, such as names, job titles, companies, phone numbers, email addresses, websites and addresses.</li>
<li>Anything you add to a contact: notes (typed, or dictated using your phone's speech recognition), the event you met them at, follow-up status, reminders and messages you draft.</li>
<li>Your own "My card" details, if you set them up.</li>
<li>If you set up a visitor form for an event: the details visitors send you through it.</li>
</ul>
<h3>Email</h3>
<ul>
<li>Your email templates, their attachments, and a record of each email sent (who it went to, when, and whether it was delivered or failed).</li>
<li>Which links in your template emails were clicked, so you can see responses in your reports.</li>
<li>If you connect Gmail, a secure access token that lets us send emails from your account. It is stored encrypted.</li>
</ul>
<h3>Ask Nitya</h3>
<p>Your questions to Nitya, and Nitya's answers and research about your contacts' companies and roles.</p>
<h3>Location ("My network")</h3>
<p>Only if you turn My network on: your device's location, updated while you use the app with it on. If you never turn it on, we do not collect your location.</p>
<p>{{plans}}</p>
<h3>Payments</h3>
<p>The plans you buy, amounts, GST, payment status and invoice details (your name, email, phone and state). Card, UPI and bank details are handled by Razorpay. We do not receive or store them.</p>
<p>{{/plans}}</p>
<h3>Usage and technical data</h3>
<p>When you last used the app, how many cards you have scanned, which screens you open and the steps you take in the app or web panel (for example, scanning a card or connecting Google{{plans}}, or starting a purchase{{/plans}}), your app version, records of the AI processing done for your account (to manage costs and fair use), your IP address and server logs used for security and troubleshooting. This activity record does not include the contents of your cards or messages.</p>
<p>The mobile app also sends crash reports and diagnostics (such as your device model, operating system version, an installation ID and your username) through Google Firebase Crashlytics, and, if you allow notifications, a device token used by Google Firebase Cloud Messaging to deliver them.</p>

<h2>2. How we use your data</h2>
<ul>
<li>To provide the Service: read your cards, save and show your contacts, sync them to your Google account, draft and send messages, run Ask Nitya, and show My network.</li>
<li>To manage your account{{plans}}, free scans and plans, process payments and issue GST invoices{{/plans}}.</li>
<li>To send you service emails, such as account notices{{plans}}, plan reminders and receipts{{/plans}}.</li>
<li>To keep the Service secure, prevent fraud and abuse, and enforce our <a href="/terms">Terms</a>.</li>
<li>To understand how the Service is used and improve it, and so our support team can contact you if you seem to be stuck or have stopped using NoKard, to help or to ask for feedback.</li>
<li>To meet our legal, tax and accounting obligations.</li>
</ul>
<p>We do not sell your personal data. We do not use your contacts' details for our own marketing, and we do not use your data or Google data to show you advertising.</p>

<h2>3. Contacts' personal data</h2>
<p>Business cards contain personal data about other people. When you scan a card, we process that person's details on your behalf, only to provide the Service to you. You are responsible for having a lawful reason to collect and use their details, and for respecting their wishes, for example when they ask you not to contact them again. If someone asks us about their data held in your account, we may pass the request on to you.</p>

<h2>4. AI processing</h2>
<p>To read cards and power AI features, we send card images and text to our AI service providers: Microsoft Azure (text recognition), OpenAI and Google (Gemini). They process this data to return results to us, under their terms for business customers and their own privacy policies. We send them only what is needed for the feature you are using. For Ask Nitya, the names of the company and person on a card are used to search the public web and read the company's public website.</p>

<h2>5. Google user data</h2>
<p>If you connect your Google account, NoKard asks only for the access it needs:</p>
<ul>
<li><strong>Google Sign-In</strong> (name, email address and profile picture) to log you in;</li>
<li><strong>Google Drive and Sheets</strong> with the "drive.file" permission, which lets NoKard create and update only the files it made, such as the "NoKard" Sheet of your contacts and the folder of card photos. NoKard cannot see your other files;</li>
<li><strong>Gmail</strong> with the "gmail.send" permission, only if you turn on template emails. It lets us send emails you have set up, from your address. We cannot read your inbox.</li>
</ul>
<p>NoKard's use and transfer of information received from Google APIs will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. We use Google data only to provide the features you turned on, we do not use it for advertising, and we do not transfer it to others except as needed to provide those features, for security, or as the law requires. People do not read your Google data unless you ask us to for support, it is needed for security, or the law requires it. You can remove NoKard's access at any time in the app or at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>.</p>

<h2>6. Who we share data with</h2>
<ul>
<li><strong>Service providers</strong> who help us run NoKard, under contracts that protect your data: Google Cloud (hosting and database, in India), Microsoft Azure, OpenAI and Google (AI processing),{{plans}} Razorpay (payments),{{/plans}} Google Firebase (crash reports and push notifications), and email delivery services for our service emails.</li>
<li><strong>People you choose to share with:</strong> contacts you email or message, people you share your My card link with, and, if My network is on, other users who also have it on (your name, phone number and approximate distance and location).</li>
<li><strong>Your organisation:</strong> if your account was given to you by an organisation, its administrators may see your account and data in the web panel.</li>
<li><strong>When the law requires it,</strong> or to protect the rights, safety and security of our users, the public or {{company}}.</li>
<li><strong>In a business transfer,</strong> such as a merger or sale, where this Privacy Policy will continue to apply to your data.</li>
</ul>

<h2>7. App permissions</h2>
<ul>
<li><strong>Camera:</strong> to photograph business cards.</li>
<li><strong>Microphone:</strong> only when you tap the mic to dictate a note. Speech is turned into text by your phone's speech recognition service.</li>
<li><strong>Location:</strong> only when you turn on My network.</li>
<li><strong>Notifications:</strong> to remind you of scheduled follow-ups, and to send service messages such as nearby alerts, offers and plan reminders.</li>
</ul>
<p>"Save to phone contacts" opens your phone's own contact screen, so NoKard does not need access to your contact list. You can change permissions at any time in your phone's settings.</p>

<h2>8. How long we keep data</h2>
<ul>
<li>We keep your account and contacts while your account is active. Contacts you delete are removed from your lists.</li>
<li>Locations in My network are hidden after 24 hours without an update, and are replaced each time the app updates them.</li>
<li>{{plans}}Payment and invoice records are kept for as long as tax and accounting laws require, even after an account is closed.{{/plans}}</li>
<li>When you delete your account in the app (<strong>Profile → Delete account</strong>), we immediately erase your cards and their photos, notes, events, email templates and attachments, emails waiting to be sent, your Gmail connection, Ask Nitya chats and research, your location, profile photo, name, email address, mobile number and password, and NoKard's data on your phone. We keep{{plans}} payment and GST invoice records as tax law requires, and{{/plans}} usage and cost counts, which stay linked only to your username (no name or contact details). If you ask us by email instead, we do the same within 30 days. Data in your own Google Sheet and Drive stays under your control.</li>
</ul>

<h2 id="delete">Deleting your NoKard account</h2>
<p>In the NoKard app, open <strong>Profile → Delete account</strong>, type DELETE and confirm. If you no longer have the app, send a deletion request from your registered email address to {{email}}; we delete the account and its data within 30 days. What is erased and what we keep is described in "How long we keep data" above.</p>

<h2>9. Security</h2>
<p>Data travels to and from our servers over encrypted connections (HTTPS). Passwords are hashed, and Google access tokens are stored encrypted. Access to the admin panel is limited by roles and permissions. No system is completely secure, so please use a strong password and keep your phone protected.</p>

<h2>10. Your rights and choices</h2>
<p>Subject to the law that applies to you, including India's Digital Personal Data Protection Act, 2023, you can:</p>
<ul>
<li>see and correct your account details in the app;</li>
<li>ask for a summary of the personal data we hold about you;</li>
<li>ask us to correct, complete, update or delete your data;</li>
<li>withdraw your consent, for example by turning off My network, disconnecting Google or deleting your account in the app (withdrawing consent does not affect what was done before);</li>
<li>nominate another person to exercise your rights if you die or become unable to;</li>
<li>raise a complaint with us, and if you are not satisfied with our response, with the Data Protection Board of India.</li>
</ul>
<p>To use any of these rights, contact us using the details below. We may need to confirm your identity first.</p>

<h2>11. Children</h2>
<p>NoKard is for business use and is not meant for anyone under 18. We do not knowingly collect personal data from children. If you believe a child has given us their data, contact us and we will delete it.</p>

<h2>12. Changes to this policy</h2>
<p>We may update this Privacy Policy from time to time. The date at the top of this page shows when it last changed. If a change is significant, we will tell you in the app or by email before it takes effect.</p>

<h2>13. Contact and grievance officer</h2>
<p>For questions, requests or complaints about your personal data, contact our Grievance Officer:</p>
{{contact}}
<p>We aim to respond within 30 days.</p>
`;

export const DEFAULT_LEGAL: Record<LegalKey, string> = { terms: TERMS.trim(), privacy: PRIVACY.trim() };
