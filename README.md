# NoKard

Photograph business cards with your phone. AI reads the details, the card is saved as a contact (on the NoKard server
and in the user's **own** Google Sheet, with the photo in their **own** Google Drive), and the app helps you follow up:
AI-drafted WhatsApp or email messages, automatic template emails from your Gmail, reminders, and an AI assistant
("Ask Nitya") that researches the person and company on the web.

This README explains the whole repo: what each part does, and how every flow works from the tap on the phone to the
database. The diagrams are [Mermaid](https://mermaid.js.org/) and render on GitHub and in the VS Code Markdown preview.

---

## Contents

1. [The big picture](#1-the-big-picture)
2. [Repo map](#2-repo-map)
3. [Mobile app (Flutter)](#3-mobile-app-flutter)
   - [Screens and navigation](#31-screens-and-navigation)
   - [Flow: log in / sign up](#32-flow-log-in--sign-up)
   - [Flow: scanning a card (the core flow)](#33-flow-scanning-a-card-the-core-flow)
   - [Flow: Google Drive connect and sync](#34-flow-google-drive-connect-and-sync)
   - [Flow: contacts, search and duplicates](#35-flow-contacts-search-and-duplicates)
   - [Flow: follow-ups](#36-flow-follow-ups)
   - [Flow: email templates (from the user's Gmail)](#37-flow-email-templates-from-the-users-gmail)
   - [Flow: Ask Nitya](#38-flow-ask-nitya)
   - [Flow: plans and payments](#39-flow-plans-and-payments)
   - [Flow: events, My card, My network](#310-flow-events-my-card-my-network)
   - [Mobile file guide](#311-mobile-file-guide)
4. [Server and admin panel (Next.js)](#4-server-and-admin-panel-nextjs)
   - [How every request is handled](#41-how-every-request-is-handled)
   - [API reference (used by the phone)](#42-api-reference-used-by-the-phone)
   - [Card reading pipeline](#43-card-reading-pipeline)
   - [Background workers](#44-background-workers)
   - [System email (admin → app users)](#45-system-email-admin--app-users)
   - [Admin panel](#46-admin-panel)
   - [Database](#47-database)
   - [Server file guide](#48-server-file-guide)
5. [Setup and running](#5-setup-and-running)
6. [Building and releasing the app](#6-building-and-releasing-the-app)
7. [Development rules](#7-development-rules)

---

## 1. The big picture

```mermaid
flowchart LR
    subgraph Phone["📱 Phone: Flutter app (mobile/)"]
        APP[NoKard app]
        LOCAL[(On the phone:<br/>login, scan queue,<br/>scheduled follow-ups,<br/>My card)]
    end

    subgraph Server["🖥️ Server: Next.js (web/)"]
        API[API routes<br/>app/*/route.ts]
        ADMIN[Admin panel<br/>/admin]
        WORKERS[Background workers<br/>email every 30 s / 60 s]
    end

    DB[(PostgreSQL<br/>users, cards, plans,<br/>payments, emails, usage)]

    subgraph AI["🤖 AI providers"]
        AZ[Azure Document<br/>Intelligence OCR]
        OAI[OpenAI]
        GEM[Google Gemini]
    end

    subgraph Google["Google (the user's own account)"]
        SHEET[Google Sheet<br/>'NoKard' / tab Cards]
        DRIVE[Google Drive<br/>card photos]
        GMAIL[Gmail<br/>template emails]
    end

    RZP[Razorpay<br/>payment links]
    BROWSER[Admin in a browser]

    APP <-->|"HTTPS + Bearer token"| API
    APP --- LOCAL
    APP -->|"drive.file: writes rows + photos directly"| SHEET
    APP --> DRIVE
    API <--> DB
    ADMIN <--> DB
    WORKERS <--> DB
    API -->|"read card, drafts,<br/>search, Ask Nitya"| AI
    WORKERS -->|"send from user's Gmail"| GMAIL
    API -->|"create link / verify"| RZP
    BROWSER --> ADMIN
```

**In one sentence each:**

| Part | What it does |
|---|---|
| **Mobile app** (`mobile/`) | Flutter, Android first. Login, camera, background scanning queue, contacts, follow-ups, plans, My card, My network, Ask Nitya. Writes cards to the user's Google Sheet/Drive **directly from the phone**. |
| **Server** (`web/`) | One Next.js project that is both the **API** for the app and the **admin panel**. Reads cards with AI, stores every card, handles plans/payments (Razorpay), sends emails, logs AI cost. |
| **PostgreSQL** | Users, every scanned/saved card (details + photos), events, plans, payments and invoices, email templates and outbox, Ask Nitya chats, usage counts, AI usage. Tables are created automatically. |
| **Google** | Each user connects *their own* Google account. The app only gets `drive.file` (it sees only files it made). Optional Gmail `gmail.send` lets the server send the user's template emails. |
| **AI** | Azure OCR + OpenAI, or OpenAI alone, or Gemini: whichever is configured. Used for reading cards, drafting follow-ups, plain-words search and Ask Nitya. |

---

## 2. Repo map

```
scanner-app/
├── README.md                  ← this file
├── brand/                     logo (nokard-mark.svg)
├── release/                   nokard.apk (the build served at /app.apk)
├── release-server-url.txt     the production server address used by the release build
│
├── mobile/                    Flutter app
│   ├── lib/
│   │   ├── main.dart          start: saved login? → Shell : Login
│   │   ├── app_state.dart     shared state: account, Google, contacts, events, save/sync logic
│   │   ├── api.dart           every call to the server + Session (login token)
│   │   ├── scan_queue.dart    background scanning (Chat tab / Keep scanning)
│   │   ├── user_sheet.dart    writes to the user's Google Sheet + Drive
│   │   ├── google_account.dart  Google sign-in, Drive token, Gmail handoff
│   │   ├── records.dart       sheet columns, Contact model, duplicates
│   │   ├── …                  (full list in §3.11)
│   │   └── screens/           one file per screen/tab
│   ├── android/ ios/          platform projects (Android is the shipped one)
│   ├── build_release.sh       builds release/nokard.apk
│   ├── dev.sh                 runs on a USB-connected phone with hot reload
│   └── google-web-client-id.txt  Google Web OAuth client ID (not a secret)
│
└── web/                       Next.js server (API + admin panel)
    ├── app/
    │   ├── admin/             admin panel pages, _components/, api/ (admin-only routes)
    │   ├── login/ register/ auth/google/ me/     account routes
    │   ├── scan/ cards/ draft/ search/ ask/      card routes
    │   ├── events/ network/                      events & My network
    │   ├── billing/                              plans, checkout, Razorpay return, history, invoices
    │   ├── email/                                user email templates, Gmail, outbox, click tracking
    │   ├── card/ card.vcf/                       public "My card" page + contact file
    │   └── app.apk/ health/ avatar/ mail-image/  public helpers
    ├── lib/                   all server logic (stores, AI, email, billing…) – see §4.8
    ├── scripts/               CLI tools: seed, users, extract, online, network-sim, db-import
    ├── instrumentation.ts     runs once at startup: banner + starts the workers
    ├── Dockerfile, deploy.sh  Cloud Run deployment
    └── .env.example           every setting, explained
```

---

## 3. Mobile app (Flutter)

### 3.1 Screens and navigation

```mermaid
flowchart TD
    START([App opens<br/>main.dart]) --> HAS{Saved login<br/>on the phone?}
    HAS -- no --> LOGIN[Login screen]
    HAS -- yes --> SHELL
    LOGIN -->|username/email + password| SHELL
    LOGIN -->|Continue with Google| GL[google_login.dart] -->|new account: ask mobile no.| SHELL
    LOGIN -->|Create account| REG[Register screen] --> SHELL

    SHELL[["Shell screen (bottom bar)<br/>opens on Chat"]]
    SHELL --> HOME[Home<br/>priorities, scans left,<br/>connect / sync Google]
    SHELL --> CONTACTS[Contacts<br/>search, filters, duplicates]
    SHELL --> FU[Follow-ups<br/>New / Hot / Warm leads]
    SHELL --> CHAT[Chat<br/>send card photos + notes]
    SHELL --> SCANBTN((Scan button))

    SCANBTN --> CANSCAN{Scans left?}
    CANSCAN -- no --> PLANS[Plans screen]
    CANSCAN -- yes --> CAM[Camera] --> CHAT

    CONTACTS --> CONTACT[Contact screen<br/>call, WhatsApp, status, tags, note]
    CONTACT --> FOLLOW[Follow up screen<br/>AI draft → WhatsApp / email]
    CONTACT --> NITYA[Ask Nitya chat]
    CONTACTS --> DUP[Duplicate compare]

    HOME --> MENU[Account menu]
    MENU --> PLANS
    MENU --> HIST[Purchase history]
    MENU --> MYCARD[My card QR]
    MENU --> NET[My network map]
    MENU --> TPL[Email templates + Clicks report]
    MENU --> OUT([Log out / Disconnect Google])
```

> The **Insights** tab exists (`screens/insights_tab.dart`) but is currently switched off in `shell_screen.dart`.

**Where state lives:** one `AppState` ([app_state.dart](mobile/lib/app_state.dart)) is created by the Shell and shared
by all screens. It holds the account (plan, name, photo), the Google connection, the contact list (Sheet rows +
cards only on the server), the events list, custom tags and the `ScanQueue`.

When the app opens or comes back to the foreground, the Shell calls `GET /me` so admin changes (plan given, name
changed, account removed) show up without logging out. A `401` sends the user back to the Login screen.

---

### 3.2 Flow: log in / sign up

There are three ways in, and all end with the same thing: a **30-day session token** saved on the phone
(`Session` in [api.dart](mobile/lib/api.dart)), sent as `Authorization: Bearer <token>` on every request.

```mermaid
sequenceDiagram
    actor U as User
    participant App as App
    participant G as Google Sign-In
    participant S as Server
    participant DB as PostgreSQL

    alt Username / email + password
        U->>App: types credentials
        App->>S: POST /login
        S->>DB: verify scrypt hash (users)
        S-->>App: token + user + plan status
    else Create account
        U->>App: username, name, email, mobile, password, photo?
        App->>S: POST /register
        S->>DB: create user (10 free scans)
        S--)S: "Welcome" system email (if a template is published)
        S-->>App: token + user + plan
    else Continue with Google
        App->>G: pick account
        G-->>App: ID token
        App->>S: POST /auth/google {idToken}
        S->>S: verify JWT against Google's keys
        S->>DB: find by Google id → else by email (link) → else create user
        S-->>App: token + user + needsPhone
        opt needsPhone
            App->>U: ask mobile number → PATCH /me
        end
        App->>G: connect Drive with the same account
    end
    App->>App: save Session, open Shell
```

Security details (server side, [web/lib/http.ts](web/lib/http.ts) and [web/lib/session.ts](web/lib/session.ts)):

- The token is `base64url(payload).HMAC-SHA256` signed with `SESSION_SECRET`. Changing that secret logs everyone out.
- A **password reset** invalidates every token issued before it. A removed user's token never works again.
- Only failed logins count against the limits: 5 per account from one address, 30 per address, 100 an hour per account
  from all addresses (15 minutes unless said). Sign-ups: 5 / hour per IP.
- The admin panel has its own login (`/admin/api/login`): an optional Cloudflare Turnstile bot check (Settings → API
  keys), then a code from an authenticator app for admins and for any role that sees
  other people's data or shared settings. Its session lasts 12 hours, and `/admin/api` accepts no
  other, so the app's `/login` can't be used to get around these.
- Admins get an email after 5 failed logins in 15 minutes; Settings → Security lists recent logins.
- With `APP_ENV=development` in `web/.env` the authenticator step is skipped. Never set that on a public server.
- Sign-up emails a 6-digit code (`/register/code`); **Forgot password** uses one too (`/password/forgot`, `/password/reset`).
  Google sign-in links to an existing account only if its email is verified. All of this needs a mailbox
  (Email → Mail accounts); without one, sign-up skips the code and password resets are done by an admin.
- Lost phone and backup codes: `npm run users -- reset-2fa <username>` on the server. Locked out by wrong Turnstile
  keys: start the server with `TURNSTILE_DISABLED=1`.
- The caller's address is the last `X-Forwarded-For` entry. With a second proxy in front, set `TRUSTED_IP_HEADER`
  (Cloudflare: `cf-connecting-ip`).

---

### 3.3 Flow: scanning a card (the core flow)

There are two ways to scan:

- **Quick / background (default):** the scan button or the Chat camera. Photos go into the **scan queue** and you can
  keep shooting; up to 3 cards are read at once in the background and appear in the Chat as replies.
- **Review mode:** on the Scan screen with *Keep scanning* turned off, you wait for the result and the
  **Card scanned** screen opens so you can edit fields, add quick tags and a (voice) note before saving.

```mermaid
sequenceDiagram
    actor U as User
    participant App as App (ScanQueue / AppState)
    participant S as Server
    participant AI as AI reader
    participant DB as PostgreSQL
    participant GS as User's Google Sheet + Drive

    U->>App: take photo (front, optional back)
    App->>App: copy photo to app storage, add to queue (survives app restart)
    App->>S: POST /scan (multipart: image, back)
    S->>S: check login, take one scan from allowance (chargeScan)
    alt no scans left
        S-->>App: 402 → app shows Plans
    end
    S->>S: rate limit (60/hour), fix rotation, resize to JPEG
    S->>AI: read card (see §4.3)
    alt AI could not read it
        S->>S: give the scan back (refund)
        S-->>App: error → shown in Chat with "Retry"
    end
    S->>DB: store card as "scanned" (details + photos)
    S-->>App: fields + cardId + plan status
    App->>App: build sheet row (records.dart): event, tags, status, note, Source
    App->>S: POST /cards (record, scanId=cardId)
    S->>DB: mark that stored scan as saved
    S->>DB: queue a template email if one matches (see §3.7)
    S-->>App: card id (+ email status)
    alt Google Drive connected
        App->>GS: upload photo(s) to "Card Scanner Photos" folder
        App->>GS: append row to the Sheet
        App->>S: PATCH /cards/:id {drive: synced}
    else not connected / Google error
        App->>App: keep as "not synced" (synced later, see §3.4)
    end
    App-->>U: contact appears in Chat and Contacts
```

**What a saved card looks like** (the Sheet columns, built in [records.dart](mobile/lib/records.dart) and mirrored on
the server in [web/lib/cardRecord.ts](web/lib/cardRecord.ts)):

`Date | Name | Designation | Business | Address | City | State | Country | Zip Code | Website | Category | Social Media | Notes | Email1 | Email2 | Contact1 | Contact2 | Contact3 | Card | Card Back | Event | Tags | Status | Conversation Note`

- **Date** is a real date/time. **Category** is the type of business, guessed by the AI.
- **Contact1–3 / Email1–2** hold the first three phones and two emails; extras go into **Notes**.
- **Card / Card Back** are "View card" links to the photos in Drive.
- **Event** = the "Saving to" event, **Tags** = quick tags, **Status** = lead status (New, Hot, Warm, Followed up,
  Quoted, Cold; set from the tags at first), **Conversation Note** = typed or spoken notes (one line per note).
- Every value except Date is written as plain text, so `+91…` stays intact and nothing runs as a formula.
- Older sheets with only the first 19 columns get the new headers added automatically.

**Notes in the Chat:** a note you send goes to the newest card (still in the queue, or already saved). Replying to a
card's bubble attaches the note to that card.

---

### 3.4 Flow: Google Drive connect and sync

Every card is **always saved on the server first**, so Google is optional. Connecting Google puts cards in the
user's own Sheet too.

```mermaid
flowchart TD
    A[User taps<br/>Connect Google Drive] --> B[Google account picker +<br/>consent: drive.file<br/>optional: gmail.send]
    B --> C{Allowed Drive?}
    C -- no --> X[Show 'tick the Drive box' message]
    C -- yes --> D[Find or create the user's Sheet<br/>and 'Card Scanner Photos' folder]
    D --> E{Cards saved<br/>while not connected?}
    E -- no --> DONE([Connected])
    E -- yes --> ASK{App asks:<br/>Sync now?}
    ASK -- Not now --> KEEP[Cards stay in NoKard only<br/>'Sync now' on Home/Chat later]
    ASK -- Sync --> SYNC[For each not-synced card:<br/>download photo from server →<br/>upload to Drive → append row →<br/>PATCH /cards/:id synced]
    SYNC --> DEL[Also remove rows of cards<br/>deleted while offline]
    DEL --> DONE
    B -. gmail.send ticked .-> GM[One-time code → POST /email/gmail<br/>server keeps encrypted refresh token]
```

- Google access is remembered **per app user and Google account**, so logging out and back in keeps the connection.
- Without Drive, the Contacts list reads cards from the server (`GET /cards`), photos from `GET /cards/:id/photo`.
- Deleting a card removes its Sheet row and moves its photos to the Drive trash. On the server it is only hidden
  (`deleted_at`).
- If the Sheet or folder was deleted in Drive, it's recreated on the next save.

---

### 3.5 Flow: contacts, search and duplicates

- **Contacts tab** lists every card (Sheet rows + server-only cards), newest first, with filters: Hot leads,
  Follow-up due, a tag, an event, or **Duplicates**.
- **Instant search** runs on the phone: every typed word must appear on the card, accents don't matter, and a country
  finds its other names and phone code ("Turkey" finds Türkiye and +90).
- **Search with AI** sends only the *sentence* (plus the user's event and tag names) to `POST /search`. The AI returns
  a search plan (words per column, dates), and the phone runs it over the contacts. Contacts never leave the phone
  for this.
- **Duplicates** groups cards that share an email or phone (last 10 digits). *Compare* shows them side by side
  (Same / Different per field). Nothing is merged automatically.
- **Contact screen:** call, WhatsApp, email, open website/maps, change status and tags, edit the note (saved in one
  update to Sheet + server), save to phone contacts, scan the back side, Ask Nitya, follow up.

---

### 3.6 Flow: follow-ups

```mermaid
flowchart LR
    C[Contact] --> F[Follow up screen]
    F -->|POST /draft<br/>name, role, business, event, note, tags| AI[AI writes a WhatsApp<br/>or email message]
    AI --> F
    F --> WHEN{When?}
    WHEN -- Send now --> OPEN[Open WhatsApp / mail app<br/>with the message typed in]
    WHEN -- 7 PM / tomorrow 10 AM --> SCHED[Saved on the phone +<br/>local notification]
    SCHED -->|at that time| NOTIF[🔔 '3 follow-ups ready to send'] --> TAB[Follow-ups tab:<br/>send each in one tap]
    OPEN --> STATUS[Status → Followed up]
```

- Drafts are not stored on the server (only counted for the dashboard).
- WhatsApp doesn't let apps send by themselves, so the user always taps **Send** in WhatsApp.
- Scheduling lives in [scheduler.dart](mobile/lib/scheduler.dart): one notification per time slot.

---

### 3.7 Flow: email templates (from the user's Gmail)

Users can keep up to **5 templates** (Account menu → Email templates). They go **from the user's own Gmail** to the
people whose cards they save.

```mermaid
flowchart TD
    SAVE[Card saved with an email<br/>POST /cards] --> MATCH{Active template<br/>for this card?}
    MATCH -- none --> NOPE([nothing sent])
    MATCH -- yes --> PICK[Pick best: template for the card's event<br/>beats 'All events'; newest wins]
    PICK --> MODE{Template mode}
    MODE -- auto --> NOW[send_at = now]
    MODE -- scheduled --> LATER[send_at = next 'HH:MM'<br/>in the user's time zone]
    MODE -- manual --> NOPE2([only when the user taps<br/>Email in Chat / contact])
    NOW & LATER --> FILL[Fill {{name}}, {{company}}, {{event}},<br/>{{my_name}}… → email_outbox]
    FILL --> GMAIL{Gmail connected?}
    GMAIL -- no --> WAIT[status: waiting_gmail]
    WAIT -->|user connects Gmail| PEND
    GMAIL -- yes --> PEND[status: pending]
    PEND -->|worker every 30 s| SEND[Send via Gmail API<br/>with attachments + buttons]
    SEND --> SENT[sent / failed]
    SENT -.->|recipient clicks a button| CLICK[/email/click/id/n<br/>logs click → redirects/]
    CLICK --> REPORT[Clicks report in the app]
```

- Buttons (up to 3) are links that pass through the server so clicks can be counted.
- Gmail: the app gets a one-time code with the `gmail.send` scope, the server turns it into a refresh token and keeps
  it **encrypted** (`gmail_accounts`). Needs the Google web client ID + secret set in admin **Settings → API keys**.
- Code: [web/lib/email.ts](web/lib/email.ts), [mobile/lib/email_api.dart](mobile/lib/email_api.dart),
  [email_templates_screen.dart](mobile/lib/screens/email_templates_screen.dart).

---

### 3.8 Flow: Ask Nitya

An AI chat about **one card**: who is this person, what does the company do, how should I approach them.

```mermaid
sequenceDiagram
    actor U as User
    participant App
    participant S as Server (lib/askCard.ts)
    participant AI as OpenAI (web search) or Gemini (Google Search)
    participant Web as Business website

    U->>App: question on a contact
    App->>S: POST /ask {card details, chat so far, question, cardKey}
    S->>AI: is this about this card?
    alt off topic
        S-->>App: fixed "I can only help with this card" reply
    end
    S->>Web: read home + services/about/contact pages (public addresses only)
    S->>AI: answer using card + website text + web search
    S->>AI: review the answer (re-ask if it fails the check)
    S->>S: save question + answer (nitya_messages)
    S-->>App: answer
```

- Chats are kept on the server per user and card, so they survive reinstalls and show on other phones
  (`GET /ask?card=…`, cleared with `DELETE /ask?card=…`).
- The website reader ([web/lib/siteText.ts](web/lib/siteText.ts)) refuses private/local addresses and parked domains.
- Limited to 100 questions per user per hour. Each call (and web search) is logged in AI usage with its cost.

---

### 3.9 Flow: plans and payments

```mermaid
stateDiagram-v2
    [*] --> Free: sign up (10 free scans)
    Free --> NoScans: free scans used up<br/>(email: free_scans_used_up)
    Free --> Active: buys a plan / admin gives one
    NoScans --> Active: buys a plan / admin gives one
    Active --> Active: buy again → days + scans added on top
    Active --> NoScans: plan expires<br/>(emails: ending soon 7 days before, ended)
    note right of Active
        Plan scan limit is "fair use":
        scanning never stops, the user
        is only flagged in the admin panel.
    end note
```

Buying a plan:

```mermaid
sequenceDiagram
    actor U as User
    participant App
    participant S as Server
    participant R as Razorpay
    participant DB as PostgreSQL

    U->>App: Plans → Buy
    App->>S: POST /billing/checkout {planId}
    S->>DB: payment row (status: created)
    S->>R: create Payment Link (price + GST, 60 min)
    S-->>App: link URL
    App->>R: open in browser (UPI / card / net banking)
    U->>R: pays
    R->>S: redirect to /billing/return (signed)
    S->>S: verify signature → mark paid, start plan,<br/>issue GST invoice no. (NC/26-27/0001)
    S--)U: "Plan bought" email (+ invoice PDF if set up)
    Note over App,S: If the user never comes back through the return page:<br/>the app's next GET /billing, or the minute worker,<br/>asks Razorpay and settles the payment.
    App->>S: GET /billing (on return to the app)
    S-->>App: plan active
```

- Money is stored in **paise** (₹1 = 100). Taking a scan and confirming a payment lock the user's row in a
  transaction, so nothing is double-counted.
- **Purchase history** (`GET /billing/history`) lists paid plans with a signed, expiring link to the GST invoice PDF.
- Invoices need the seller's details (legal name, address, GSTIN, SAC) entered on the admin **Plans** page.
- Admins are never charged for scans.

---

### 3.10 Flow: events, My card, My network

**Events ("Saving to")** – the conference or expo new cards are saved under. Picked on the Scan screen or in the Chat
(the choice is shared). Stored on the server (`/events`, `/events/current`) so the list is the same on every phone.
Each card keeps the event it was scanned with, even if the choice changes while it's still in the queue.

**My card** – the user's own digital business card:

```mermaid
flowchart LR
    A[My card screen<br/>details kept on the phone] --> B["Link /card?d=&lt;base64 JSON&gt;<br/>+ QR code"]
    B --> C[Someone scans the QR]
    C --> D[Public contact page<br/>with current profile photo]
    D --> E[Save contact → /card.vcf]
```

The details travel **inside the link**, so the server stores nothing for My card.

**My network** – see other NoKard users nearby on a map (1–30 km):

- Turning it on sends the phone's location (`PUT /network`), only while the app is open (on open, on resume, every
  minute on the map). Turning it off deletes the location (`DELETE /network`).
- Only people who are on can see others. Locations older than 24 h are hidden.
- Tap someone to send them a note and files on WhatsApp.
- `npm run network-sim` creates fake moving users for testing; they're marked TEST on the admin Live map.

---

### 3.11 Mobile file guide

| File | Responsibility |
|---|---|
| [main.dart](mobile/lib/main.dart) | Entry point: saved session → Shell, otherwise Login. |
| [api.dart](mobile/lib/api.dart) | Every server call, `Session` (token storage), `ServerConfig` (server URL), plan/billing models, error types (`SessionExpired`, `PaymentRequired`). |
| [app_state.dart](mobile/lib/app_state.dart) | Shared state + the main actions: `saveCard`, `updateContact`, `deleteContact`, `syncToDrive`, `connectGoogle`, `reload`, photo cache. |
| [scan_queue.dart](mobile/lib/scan_queue.dart) | Background scanning (3 at a time), retries, notes per card, Chat history log. Persists to app storage. |
| [user_sheet.dart](mobile/lib/user_sheet.dart) | Google Sheets/Drive REST calls: find/create sheet and folder, append/update/delete rows, upload/download photos. |
| [google_account.dart](mobile/lib/google_account.dart) | Google Sign-In: login ID token, Drive token, Gmail one-time code. |
| [records.dart](mobile/lib/records.dart) | Sheet columns, `buildRecord`, `Contact` model, duplicate detection. |
| [models.dart](mobile/lib/models.dart) | Review form fields, `ScanResult`, `Draft`, Nitya message models. |
| [search.dart](mobile/lib/search.dart) | Instant search + AI search plan. |
| [scheduler.dart](mobile/lib/scheduler.dart) | Scheduled follow-ups and local notifications. |
| [email_api.dart](mobile/lib/email_api.dart) | Email templates, outbox, Clicks report, Gmail connect. |
| [network.dart](mobile/lib/network.dart) | My network: location permission, share/stop, nearby people. |
| [my_card.dart](mobile/lib/my_card.dart) | My card data and its link/QR encoding (must match `web/lib/card.ts`). |
| [event_picker.dart](mobile/lib/event_picker.dart) | "Saving to" picker. |
| [voice_note.dart](mobile/lib/voice_note.dart) | Note field with speech-to-text mic. |
| [phone_contact.dart](mobile/lib/phone_contact.dart) | Opens the phone's New contact screen pre-filled. |
| [whatsapp_share.dart](mobile/lib/whatsapp_share.dart) | Send note + files to a WhatsApp chat (Android native intent). |
| [profile_photo.dart](mobile/lib/profile_photo.dart), [photo_viewer.dart](mobile/lib/photo_viewer.dart) | Profile photo picker; full-screen card photos. |
| [theme.dart](mobile/lib/theme.dart), [ui.dart](mobile/lib/ui.dart), [validators.dart](mobile/lib/validators.dart) | Look and feel, shared widgets, form validation. |
| `screens/` | `login`, `register`, `google_login`, `auth_layout`, `shell`, `home_tab`, `chat_tab`, `contacts_tab`, `followups_tab`, `insights_tab` (hidden), `scan_screen`, `card_scanned_screen`, `contact_screen`, `duplicate_compare_screen`, `follow_up_screen`, `nitya_screen`, `plans_screen`, `purchase_history_screen`, `my_card_screen`, `network_screen`, `email_templates_screen`, `email_report_screen`, `email_details`, `settings_screen` (server address, dev builds only). |

---

## 4. Server and admin panel (Next.js)

One Next.js (App Router) project, Node 20.9+. Every API endpoint is a `route.ts` file; the folder path is the URL
(`app/scan/route.ts` → `POST /scan`). All server logic is in `web/lib/`.

### 4.1 How every request is handled

Every route handler is wrapped in `route(...)` from [web/lib/http.ts](web/lib/http.ts):

```mermaid
flowchart TD
    REQ[Request from app or admin panel] --> W["route() wrapper"]
    W --> K[syncApiKeys: reload API keys from DB<br/>at most every 15 s]
    K --> WK[make sure the email workers are running]
    WK --> H[Route handler]
    H --> AUTH{"requireUser / requirePerm<br/>(Bearer token + role)"}
    AUTH -- invalid / expired / removed --> E401[401 → app logs out]
    AUTH -- ok --> RL{Rate limit}
    RL -- over --> E429[429]
    RL -- ok --> V[Validate body with zod]
    V --> LOGIC[lib/ store or service<br/>deps.cards, deps.billing, …]
    LOGIC --> DB[(PostgreSQL)]
    LOGIC --> OK[JSON response]
    H -. thrown HttpError .-> ERR["{ detail: 'message' }<br/>shown to the user as is"]
```

- `deps` (in `http.ts`) holds every store and service (users, cards, billing, email, AI…), created once per server.
- Errors are always JSON `{ "detail": "…" }`, written so the app can show them to the user directly.
- **API keys** (OpenAI, Gemini, Azure, Razorpay, Google web client) are managed in **admin → Settings → API keys**,
  stored encrypted in the `settings` table. `.env` values are imported only once, the very first time.

Rate limits (per user unless noted): scans 60/h (`SCANS_PER_HOUR`), drafts 120/h, AI search 200/h, Ask Nitya 100/h,
login 10/15 min per username, sign-up 5/h per IP, My network 1500/h.

### 4.2 API reference (used by the phone)

| Method & path | Login | What it does |
|---|---|---|
| `GET /health` | – | Server is up. |
| `POST /login` | – | Username/email + password → token, user, plan. |
| `POST /register` | – | Create account (10 free scans) → token. |
| `POST /auth/google` | – | Google ID token → token (logs in, links, or creates the account). |
| `GET /me` · `PATCH /me` | ✔ | Current account and plan · change own photo / mobile number. |
| `POST /scan` | ✔ | Photo(s) → fields + `cardId`. Charges a scan, stores the card as scanned. |
| `GET /cards` | ✔ | Saved cards (`?drive=not_synced` for ones to sync). |
| `POST /cards` | ✔ | Save a card (`record`, `scanId`, photos). Queues a template email. |
| `PATCH /cards/:id` · `DELETE /cards/:id` | ✔ | Edit details / mark synced · hide the card. |
| `GET /cards/:id/photo?side=front\|back` | ✔ | Card photo (JPEG). |
| `POST /draft` | ✔ | AI follow-up message (WhatsApp or email). |
| `POST /search` | ✔ | Plain-words sentence → search plan. |
| `POST /ask` · `GET /ask?card=` · `DELETE /ask?card=` | ✔ | Ask Nitya: ask · chat history · clear. |
| `GET /events` · `POST /events` · `PUT /events/current` | ✔ | Events list · add/use one · set the current one. |
| `GET/PUT/DELETE /network` | ✔ | My network: nearby people · share location · turn off. |
| `GET /billing` | ✔ | Allowance, plans on offer, pending link (and settles pending payments). |
| `POST /billing/checkout` | ✔ | Razorpay payment link for a plan. |
| `GET /billing/return` | – | Razorpay redirect after paying (signature checked). |
| `GET /billing/history` · `GET /billing/invoice/:id` | ✔ / signed link | Purchase history · GST invoice PDF. |
| `GET/POST /email/templates`, `…/templates/:id`, `…/attachments` | ✔ | User's email templates and files. |
| `POST /email/gmail` · `DELETE /email/gmail` | ✔ | Connect / disconnect Gmail. |
| `POST /email/send` | ✔ | Send a template to a card now. |
| `GET /email/outbox` · `/email/outbox/:id` · `GET /email/report` | ✔ | Sent/scheduled emails · Clicks report. |
| `GET /email/click/:id/:n` | – | Tracked button link in an email → redirect. |
| `GET /card?d=` · `GET /card.vcf?d=` | – | Public My card page · contact file. |
| `GET /avatar/:username` | signed link | Profile photo. |
| `GET /app.apk` | – | Download the latest Android app. |
| `GET /mail-image/:id` | – | Images used in system emails. |

Admin-only endpoints live under `/admin/api/...` (users, cards, stats, reports, AI usage, plans, billing, API keys,
mail accounts, templates, routing, logs, network).

### 4.3 Card reading pipeline

[web/lib/extract.ts](web/lib/extract.ts) picks the reader; `EXTRACTOR=azure|openai|gemini` forces one.

```mermaid
flowchart TD
    IN[Front photo + optional back<br/>normalized: EXIF rotation, resized JPEG] --> PICK{Which reader is set up?<br/>config.cardReader}
    PICK -- "Azure keys + OpenAI key" --> AZ
    PICK -- "only OpenAI key" --> OA
    PICK -- "only Gemini key" --> GE
    PICK -- none --> ERR[Error: no card reader configured]

    subgraph AZ[Azure + OpenAI  · azureExtract.ts]
        A1[Azure Document Intelligence<br/>prebuilt-read OCR] 
        A2[OpenAI reads the photo<br/>strict JSON schema]
        A1 & A2 --> A3[ocrCheck.ts: fix phones / emails / website<br/>against the exact OCR text]
    end
    subgraph OA[OpenAI only · openaiExtract.ts]
        O1[Photo → vision model<br/>OPENAI_MODEL, default gpt-4.1-mini]
    end
    subgraph GE[Gemini · geminiExtract.ts]
        G1[Photo → Gemini models<br/>tried in order on overload]
    end

    AZ & OA & GE --> OUT[CardData fields<br/>name, designation, business, address,<br/>phones, emails, website, category, …]
    OUT --> LOG[Each AI call logged in ai_usage<br/>tokens, pages, time, cost USD]
```

Test on one photo: `npm run extract -- path/to/card.jpg`. The startup banner says which reader is active.

### 4.4 Background workers

Started by [web/instrumentation.ts](web/instrumentation.ts) when the server boots (and re-checked by every request):

| Worker | Every | Does |
|---|---|---|
| Template email worker ([lib/email.ts](web/lib/email.ts)) | 30 s | Sends users' due template emails from their Gmail (`email_outbox`). |
| System mail worker ([lib/mailSend.ts](web/lib/mailSend.ts)) | 60 s | Sends scheduled system emails (`mail_scheduled`). |
| ↳ date triggers ([lib/mailTriggers.ts](web/lib/mailTriggers.ts)) | 60 s | "Plan ending soon" (7 days before) and "Plan ended" emails, each sent once. |
| ↳ payment sweep ([lib/checkout.ts](web/lib/checkout.ts)) | 10 min | Asks Razorpay about payments whose link closed; marks them paid or not. |

### 4.5 System email (admin → app users)

Separate from the users' own templates: these are emails **NoKard itself** sends to app users.

```mermaid
flowchart LR
    EV[Event: sign-up, plan bought,<br/>plan given, ending soon, ended,<br/>free scans used, password reset] --> T[Newest PUBLISHED template<br/>of that category]
    MAN[Admin presses Send<br/>General / Announcement] --> T
    T --> R{Routing rule<br/>for the category?}
    R -- no --> NOW[send now]
    R -- yes --> WHEN[mailbox + when:<br/>now / delay / time of day /<br/>days before/after plan end]
    WHEN -->|later| Q[(mail_scheduled)] -->|minute worker| NOW
    NOW --> MB[Mailbox: rule's, else round-robin<br/>of active mail accounts, else SMTP_* in .env]
    MB --> SEND[nodemailer: SMTP or Gmail OAuth]
    SEND --> LOGS[(mail_logs: every attempt<br/>resend from the admin panel)]
```

No published template for a category means nothing is sent. Drafts never send.

### 4.6 Admin panel

Open `http://localhost:8000/admin` and log in with the admin account (`npm run seed`). **Any app user** can also log
in here; what they see depends on their **role**.

**Roles** (the **Roles** page, [web/lib/permissions.ts](web/lib/permissions.ts), [web/lib/roles.ts](web/lib/roles.ts)):
a role gives, per page, **View / Create / Edit / Delete**, and on the pages with users' data (Dashboard, Cards, AI
usage, Reports, Email) **Own data** or **All users**. Create/Edit/Delete include View. Every account has a role: the one picked for it
on the Users page (**Change role**, needs Roles: Edit), or else the default role **User** (own Dashboard, Cards and AI
usage). The **Staff** role (made from the old staff flag) sees all users' data, adds users and edits their details, and
gets the app's share link. **Admins** (`users.admin`) can always do everything. Every admin API checks the caller with
`requirePerm(req, page, action)` in `lib/http.ts`, which also gives `only` (the caller) when their role sees only their
own data; the panel hides pages and buttons the role doesn't allow. Pages and their actions:

| Page | Actions | Notes |
|---|---|---|
| Dashboard, Cards, AI usage | View + Own/All | |
| Reports | View + Own/All | Own data: only their numbers (no sign-ups, active users, funnel or top users). |
| Users | View, Create, Edit, Delete | Delete also restores. Only admins can change admins. Giving or ending a plan needs Plans: Edit. |
| Roles | View, Create, Edit, Delete | Roles: Edit also lets you give users a role (so it can raise its own access: give it only to people you trust). |
| Reports, Live map | View | |
| Email | View, Create, Edit, Delete + Own/All | Also gives the person's own email (`/admin/my-email`, `/account`, `/sent`; in the Email menu: Templates, Gmail account, Sent for own data, or "My email" for all users): the person's own follow-up email from §3.7 on the web: connect their Gmail, templates (event, when to send: right away / time of day / by hand), buttons, files, and what was sent. Same `/email/…` APIs as the app (the web connects Gmail with Google's pop-up: `POST /email/gmail` with `web: true`). On the system email pages: sending, testing a mailbox and resending count as Edit; own data shows only Logs (the emails NoKard sent them: resend failed, cancel scheduled); Templates, Mail accounts and Routing need All users. |
| Plans | View, Create, Edit, Delete | |
| Settings | View, Edit | API keys, free scans, GST invoice details. |
| Share the app | View | The app's download link in the mobile app's account menu. |

The login has the same choices as the app: username or email + password (with show/hide), or **Continue with Google** (`POST /auth/google`
with `panel: true`). From the panel, Google only logs in an existing account, found by its linked Google account or by
email, and never creates one (people sign up in the app). The button uses the Google web client ID from **Settings → API keys** (or
`GOOGLE_CLIENT_ID`), and needs the panel's address (e.g. `https://scanner.sourcecube.io`, `http://localhost:8000`)
under **Authorized JavaScript origins** for that client in Google Cloud Console.

| Page | Permission | What |
|---|---|---|
| **Dashboard** `/admin` | Dashboard: View (own or all) | Users, active users, scans, failed scans, drafts, per-day and per-user activity for a date range; CSV export. |
| **Users** | Users | Add, rename, reset password, give a plan, change role, remove (soft) / restore; user detail page. |
| **Roles** | Roles | Create, edit and delete roles with their permission matrix; see how many accounts have each. |
| **Cards** | Cards: View (own or all) | Every user's cards with search, filters, photos (full screen). |
| **Reports** | Reports: View (own or all) | Numbers by day/week/month vs the previous period: sign-ups, scans, cards, payments, AI cost, emails. |
| **AI usage** | AI usage: View (own or all) | Every AI call: who, what for, model, tokens, time, estimated cost. |
| **Live map** | Live map | Everyone with My network on. |
| **Email** → Templates, Mail accounts, Routing, Logs | Email (own data: Logs only) | System email (see §4.5). Templates are built from blocks with `{{variables}}` and a live preview. |
| **Plans** | Plans | Create plans (price, GST, days, scan limit, features), free scans count, seller details for GST invoices. |
| **Settings** | Settings | API keys (OpenAI, Gemini, Azure, Razorpay, Google web client + secret) and other global settings. |

### 4.7 Database

PostgreSQL at `DATABASE_URL`. Tables are created on first connect; changes are added at the **end** of `MIGRATIONS` in
[web/lib/db.ts](web/lib/db.ts) and applied once on the next start (never edit one that already ran).

```mermaid
erDiagram
    users ||--o| accounts : "allowance & plan"
    users ||--o{ payments : buys
    users ||--o{ cards : saves
    users ||--o{ events : "Saving to"
    users ||--o| network : "My network"
    users ||--o| user_photos : has
    users ||--o{ email_templates : owns
    users ||--o| gmail_accounts : "Gmail link"
    users ||--o{ nitya_messages : "Ask Nitya"
    users ||--o{ ai_usage : "AI calls"
    users ||--o{ usage_days : "daily counts"
    plans ||--o{ payments : "plan bought"
    email_templates ||--o{ email_attachments : files
    email_templates ||--o{ email_outbox : "emails sent"
    email_outbox ||--o{ email_clicks : clicks
    mail_templates ||--o{ mail_logs : "system emails"
    mail_accounts ||--o{ mail_logs : "sent from"
```

| Group | Tables |
|---|---|
| Accounts | `users` (scrypt hash, admin flag, role, Google id, soft delete), `roles`, `user_photos`, `usage_users`, `usage_days` |
| Cards | `cards` (record JSON + photos, `drive` synced/not_synced, `saved_at`, `deleted_at`), `events`, `network`, `nitya_messages` |
| Billing | `plans`, `accounts`, `payments` (paise, GST, invoice no.), `invoice_counters`, `settings` |
| User emails | `email_templates`, `email_attachments`, `gmail_accounts`, `email_outbox`, `email_clicks` |
| System emails | `mail_accounts`, `mail_templates`, `mail_template_files`, `mail_images`, `mail_routing_rules`, `mail_scheduled`, `mail_logs`, `mail_triggers` |
| Cost | `ai_usage` |

Back up regularly (it holds payment data): `pg_dump "$DATABASE_URL" > nocard-$(date +%F).sql`

### 4.8 Server file guide

| Area | Files in `web/lib/` |
|---|---|
| Plumbing | `http.ts` (deps, `route()`, auth, rate limits), `config.ts` (env), `db.ts` (pool + migrations), `session.ts` (tokens), `secrets.ts` (encrypted API keys), `banner.ts` (startup message) |
| Users | `users.ts`, `profile.ts` (photo, validation), `googleAuth.ts` (Google ID token check), `stats.ts` (usage counts) |
| Cards | `cards.ts` (store), `cardRecord.ts` (fields → sheet row), `imaging.ts` (sharp), `schema.ts` (CardData) |
| AI | `extract.ts`, `extractCommon.ts`, `azureExtract.ts`, `openaiExtract.ts`, `geminiExtract.ts`, `ocrCheck.ts`, `draft.ts`, `search.ts`, `askCard.ts`, `siteText.ts`, `nityaChats.ts`, `aiUsage.ts` |
| Billing | `billing.ts` (plans, allowance, payments), `checkout.ts`, `razorpay.ts`, `invoice.ts`, `invoicePdf.ts`, `planInput.ts` |
| User emails | `email.ts`, `emailInput.ts` |
| System emails | `mailShared.ts` (categories, variables, rendering), `mailTemplates.ts`, `mailAccounts.ts`, `mailSend.ts`, `mailProvider.ts`, `mailTriggers.ts`, `mailInput.ts`, `mailLogQuery.ts` |
| Other | `events.ts`, `eventInput.ts`, `network.ts`, `networkInput.ts`, `card.ts` (My card page/vCard), `reports.ts` |

Scripts (`web/scripts/`, run with `npm run <name>`): `seed` (admin account), `users` (add/reset/remove/list),
`extract` (test card reading), `online` (server + Cloudflare tunnel), `network-sim` (fake My network users),
`db:import` (old JSON files → PostgreSQL).

---

## 5. Setup and running

### 5.1 Server

```bash
cd web
npm install
cp .env.example .env        # set DATABASE_URL, SESSION_SECRET, GOOGLE_CLIENT_ID, ADMIN_USERNAME/PASSWORD
npm run seed                # creates the admin account (safe to re-run; --reset-password to reset it)
npm run dev                 # development, port 8000
# or: npm run build && npm start
```

Then open `http://localhost:8000/admin`, log in, and add the AI and Razorpay keys under **Settings → API keys**.

**Card reader priority:** Azure (`AZURE_DOCINTEL_ENDPOINT` + `AZURE_DOCINTEL_KEY` + OpenAI key) → OpenAI alone →
Gemini. Drafts and Ask Nitya use OpenAI (or Gemini when that's the reader).

**On this computer** the server runs as a user service (`~/.config/systemd/user/nokard.service`, `next start -p 8000`):

```bash
npm run build && systemctl --user restart nokard   # after code or .env changes
systemctl --user status nokard                     # is it running?
journalctl --user -u nokard -f                     # live log (scans, errors)
```

**Public address:** during development none is needed (the phone reaches the PC over USB or Wi-Fi). Production runs
at the address in `release-server-url.txt` (`https://scanner.sourcecube.io`); set `PUBLIC_URL` to it. Alternatives:
Tailscale Funnel, or `npm run online` (Cloudflare tunnel).

**Managing users from the terminal:**

```bash
npm run users -- add asha --name "Asha Patel"    # prints a generated password
npm run users -- reset-password asha             # add --password "…" to choose it
npm run users -- remove asha
npm run users -- list
```

### 5.2 Google Cloud setup (one time)

Project `saas-workshop-493407`:

1. **APIs & Services → Library:** enable **Google Sheets API**, **Google Drive API** (and **Gmail API** for template emails).
2. **Google Auth Platform → Data access:** add `https://www.googleapis.com/auth/drive.file` (and `gmail.send`).
3. **Clients → Create → Web application** ("NoKard web"): put its Client ID in
   `mobile/google-web-client-id.txt` and `GOOGLE_CLIENT_ID` in `web/.env`. Put the ID and its secret in admin
   **Settings → API keys** (needed for Gmail). Add `<PUBLIC_URL>/admin/api/mail-accounts/oauth/google/callback` to
   its Authorized redirect URIs (for admin mail accounts).
4. **Clients → Create → Android:** package `com.nokard`, SHA-1 of the release key
   `30:60:26:D5:FC:38:77:2F:29:A6:79:A7:F0:49:F1:A5:94:CF:42:67`.
5. **Audience:** while in *Testing* only listed test users (max 100) can connect. **Publish app** to allow anyone.

### 5.3 Running the app on a phone (USB, hot reload)

1. Phone: enable Developer options → **USB debugging**, plug in (File transfer mode), tap **Allow**.
2. Start the server (`cd web && npm run dev`), then:

```bash
cd mobile && ./dev.sh             # debug build, hot reload on save (r reload, R restart, q quit)
cd mobile && ./dev.sh --release   # real release build over USB
cd mobile && ./dev.sh --wifi      # use the PC's Wi-Fi address instead of the USB cable
BACKEND_URL=https://… ./dev.sh    # any other server
```

By default the phone reaches the PC through the cable (`adb reverse`). `dev.sh` builds are signed with the release
key, so Google sign-in works and they install over the released app.

Tools live in `~/development`. Add to `~/.bashrc`:

```bash
export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-21/bin:$HOME/development/google-cloud-sdk/bin:$PATH"
export JAVA_HOME="$HOME/development/jdk-21"
export ANDROID_HOME="$HOME/Android/Sdk"
```

---

## 6. Building and releasing the app

```bash
cd mobile
BACKEND_URL=https://scanner.sourcecube.io ./build_release.sh   # production build
BACKEND_URL=http://<this-pc-ip>:8000 ./build_release.sh        # test build against a local server
```

This writes `release/nokard.apk` with the server address and Google client ID built in (no settings for users
to enter). The server offers it at `/app.apk`; roles with "Share the app" (and admins) get a share link for it in the app's account menu.

Without `BACKEND_URL` the script uses `PUBLIC_URL` from `web/.env`, then the Cloud Run address.

> **Signing key:** `mobile/android/upload-keystore.jks` + `key.properties` (not in git). **Back them up.** Updates
> only install over the existing app with the same key, and Google sign-in is registered to its SHA-1.

**Cloud Run** (`web/Dockerfile`, `web/deploy.sh`) is an alternative host. Note: the deploy script predates
PostgreSQL; set up a hosted database (e.g. Cloud SQL) and pass its `DATABASE_URL` before using it.

---

## 7. Development rules

- **No automated tests.** Every feature is tested by hand on the web and on the phone. Before committing:

  ```bash
  cd web && npm run typecheck
  cd mobile && flutter analyze
  ```

- **Database changes:** add a new entry at the end of `MIGRATIONS` in `web/lib/db.ts`. Never edit one that has run.
- **Sheet columns:** the app ([records.dart](mobile/lib/records.dart)) and server
  ([cardRecord.ts](web/lib/cardRecord.ts)) build the same row; change both together.
- **My card link format:** [my_card.dart](mobile/lib/my_card.dart) and [card.ts](web/lib/card.ts) must match.
- **Errors:** throw `HttpError(status, "message for the user")` in routes; the app shows `detail` as is.
- **Email categories** (`web/lib/mailShared.ts`): only add new values at the end; never remove one in use.
