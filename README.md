# Card Scanner

Photograph business cards and invitations with your phone. Azure AI reads the details (Document Intelligence OCR + Azure OpenAI) and each card is saved as a row in **your own** Google Sheet, with the photo in **your own** Google Drive.

```
mobile/   Flutter app: login, connect Google, scan, save, saved cards
web/      Next.js app: admin panel (web) + API for the phone app (login, card reading, drafts, My card). Stores no user data.
```

## How it works

- **Accounts:** users sign up in the app (10 free scans), or the admin creates them in the admin panel (`/admin`) or with `npm run users`.
- **Each user connects their own Google account in the app**, once. The app then creates a **Card Scanner** sheet (tab **Cards**) and a **Card Scanner Photos** folder in *their* Drive, and writes to them directly from the phone.
- **Limited Drive access.** The app uses Google's `drive.file` permission, so it can only see files it created, not the rest of the user's Drive.
- **The server only reads cards.** It checks the login, sends the photo to Azure (or Gemini) and returns the fields. It never sees or stores anyone's sheet, photos or Google sign-in.

Sheet columns:

`Date | Name | Designation | Business | Address | City | State | Country | Zip Code | Website | Category | Social Media | Notes | Email1 | Email2 | Contact1 | Contact2 | Contact3 | Card | Card Back | Event | Tags | Status | Conversation Note`

The last five columns were added with the NoKard design. They're added to an older sheet's header automatically the first time the new app saves to it.

How they're filled:
- **Date** is a real date and time.
- **Category** is the type of business, worked out by the AI.
- **Contact1–3 and Email1–2** hold the first three numbers and first two emails. Extras go into Notes.
- **Card** and **Card Back** are **View card** / **View back** links to the photos in Drive.
- **Event** is the "Saving to" event chosen on the scan screen. **Tags** are the quick tags. **Status** is the lead status (New, Hot, Warm, Followed up, Quoted, Cold). **Conversation Note** is the typed or spoken note.
- **Text** is stored as plain text, so `+91…` stays intact and nothing can run as a formula.

## 1. Server: web/ (Next.js)

One Next.js project holds both the admin panel and the API the phone app calls. Requires Node 20.9 or later.

```
web/
  app/                      Next.js App Router
    admin/                  admin panel: layout with sidebar, page.tsx (Dashboard), users/ (Users),
                            _components/ (shared React components), api/ (admin-only: users, stats)
    login/ me/ scan/ draft/ API routes used by the phone app (route.ts in each)
    card/ card.vcf/         public "My card" page and contact file
    health/ app.apk/        status check and the Android app download
  lib/                      shared server code: users, sessions, card reading (Azure/Gemini), drafts, config
  scripts/                  command-line tools: users, extract, online
  instrumentation.ts        prints the startup message (which AI is in use, missing settings, users)
```

```bash
cd web
npm install
cp .env.example .env        # fill in SESSION_SECRET, and the AZURE_* settings or GEMINI_API_KEY
npm run build               # after any code change
npm start                   # production server on port 8000 (or: npm run dev while developing)
```

The paths the phone app uses (`/login`, `/me`, `/scan`, `/draft`, `/card`, `/app.apk`, `/health`) are unchanged.

**Public address:** none during development: the server runs locally and the phone reaches it over USB or the same Wi-Fi (see *Running on a phone over USB*). `PUBLIC_URL` in `.env` is left empty. For going live: Tailscale Funnel (`https://card-scanner.tail3994d8.ts.net`, needs Tailscale installed and `tailscale funnel --bg 8000`) and set `PUBLIC_URL` to it. Alternatively, `npm run online` starts the server plus a Cloudflare tunnel: a temporary trycloudflare.com address, or a fixed one with `CLOUDFLARE_TUNNEL_TOKEN` + `PUBLIC_URL`.

**On this computer** the server runs as a background service (`~/.config/systemd/user/card-scanner.service`) in dev mode (`next dev -p 8000`): code changes reload by themselves, so don't also run `npm run dev` (both want port 8000). Logs: `journalctl --user -u card-scanner -f`. Restart: `systemctl --user restart card-scanner`; stop: `systemctl --user stop card-scanner`.

### Admin panel

Open `http://localhost:8000/admin` (from another computer on the Wi-Fi: `http://192.168.1.60:8000/admin`) and log in with the **admin** account. The sidebar has two pages:

- **Dashboard** (`/admin`): pick a date range (today, last 7 / 14 / 30 / 90 days, or a custom range up to 120 days back; it's kept in the address, e.g. `/admin?range=30d`). It shows app users, active users, scans and scans that couldn't be read, AI drafts, the busiest day, scans per day, per-user activity, and server status. **Export CSV** downloads the daily totals or the per-user activity for the chosen range (opens in Excel or Google Sheets). The server keeps **counts only** (in PostgreSQL); card details never leave each user's Google Sheet.
- **Users** (`/admin/users`), where you can:
- add a user (the password is generated and shown once, or set your own)
- reset a password (this signs that user out on every phone)
- rename a user
- remove a user (they're signed out immediately)

- **Email** (`/admin/email`, admins only): the emails NoKard itself sends to app users. These are separate from the templates users make in the app, which go from their own Gmail.
  - **Templates:** built from blocks (text, image, buttons, divider, space), with `{{variables}}` and a live preview. Categories marked ⚡ go out on their own: welcome, plan bought (can attach the GST invoice), plan given, plan ending soon (7 days before), plan ended, free scans used up, and password reset. Each of those uses the newest *published* template of its category; drafts never send. General and Announcement templates are sent by hand (**Send**, to chosen users).
  - **Mail accounts:** SMTP mailboxes, or Gmail connected with **Connect Google Account**. That uses the Google web client from Settings → API keys; add `<PUBLIC_URL>/admin/api/mail-accounts/oauth/google/callback` to its Authorized redirect URIs. Active mailboxes take turns sending. With none active, `SMTP_HOST`… in `.env` is used.
  - **Routing:** optional rules per category: which mailbox sends it, and when (right away, after a delay, at a time of day, or days before or after the plan's end date). Later sends wait in a queue that is checked every minute.
  - **Logs:** every attempt, with filters and CSV export. A failed email can be viewed and sent again.

- **Roles** (`/admin/roles`): who can open which parts of the panel (RBAC). A role is a named set of permissions: live map, email (manage, logs), plans, settings and roles. Everyone's dashboard, cards and AI usage, the Users page and changing other accounts (details, passwords, plans, roles) are for admins only; every user sees their own dashboard and cards in the user portal. Give a user a role on the Users page (**Change role**) and they log in to the panel with their own username and password and see only what it allows; the sidebar, every page and every admin API route check the same permissions (`web/lib/permissions.ts`). A change applies at once. Users without a role are app users only. Staff from before roles are in the **Staff** role.
  - Nobody can give a role (or a permission in a role) they don't have themselves, so no one can raise their own access.
  - On a phone the panel has a top bar (your initials open the menu) and tabs at the bottom, like the user portal.

### User portal

`/portal` is for app users (any account; the same login as the app: **Continue with Google**, or username/email and password). For the Google button, add each address the portal is opened at (e.g. `http://localhost:8000` and `PUBLIC_URL`) under the Web client's **Authorized JavaScript origins** in Google Cloud (Google Auth Platform → Clients). Every user gets their own **Dashboard** (`/portal/dashboard`, where "Open on the web" in the app lands) and **Your cards** (`/portal/cards`, every card they scanned, with photos), no role needed. It also manages their own email, through the same API the app uses, so everything is the same on the phone and the web:

- **Templates:** the user's email templates (text with `{{variables}}`, up to 3 buttons, files, when to send, which event). A change on either side shows on the other the next time that screen opens.
- **Sent emails:** waiting, scheduled, sent and failed emails, with clicks per button; unsent ones can be cancelled.
- **Clicks:** every button link goes through `/email/click/…`, which counts the click (not link checkers) and sends the person on. Totals, the last 14 days, latest clicks, and who clicked what per template.
- **Email account:** Gmail (Google asks only to send email; it uses the same redirect URI as admin mailboxes, so nothing new to add in Google Cloud) or any SMTP account (Outlook, Zoho, company mail; the login is checked before saving and the password is stored encrypted). One account per user, also shown in the app; connecting another replaces it. SMTP only connects to public servers on ports 25, 465, 587 or 2525.

Users created here are app users. Admins have every permission without a role; they're made by the seeder: set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `web/.env`, then run:

```bash
npm run seed                      # creates the admin (safe to re-run)
npm run seed -- --reset-password  # sets the admin's password back to ADMIN_PASSWORD
```

App users can also be added on the computer: `npm run users -- add <username> --password "their-password"`. Leave out `--password` to get a generated one.

### Managing users

```bash
npm run users -- add asha --name "Asha Patel"   # prints a generated password. Give it to the user.
npm run users -- reset-password asha             # add --password "…" to choose it
npm run users -- remove asha                    # locks them out immediately
npm run users -- list
```

Passwords are stored only as scrypt hashes, in PostgreSQL (see *Data*). A login lasts 30 days. Each user can do 60 scans per hour (`SCANS_PER_HOUR`).

## 2. Google sign-in setup (one-time, Google Cloud Console)

Use project `saas-workshop-493407`:

1. **APIs & Services → Library:** enable **Google Sheets API** and **Google Drive API**.
2. **Google Auth Platform → Data access:** add the scope `https://www.googleapis.com/auth/drive.file`.
3. **Google Auth Platform → Clients → Create client → Web application:**
   - Name it "Card Scanner web".
   - Copy its **Client ID** into `mobile/google-web-client-id.txt`. This is an ID, not a secret.
4. **Google Auth Platform → Clients → Create client → Android:**
   - Package name: `com.cardscanner.card_scanner`
   - SHA-1: the release key's fingerprint, `30:60:26:D5:FC:38:77:2F:29:A6:79:A7:F0:49:F1:A5:94:CF:42:67`
5. **Google Auth Platform → Audience.** While the app is in **Testing**, only the Google accounts listed under **Test users** (up to 100) can connect their Drive, so add each user's Google email there. To allow any Google account, click **Publish app**. With only `drive.file`, publishing needs no Google review.

## 3. Deploy to Google Cloud Run (permanent address)

> **Out of date:** this still uploads `users.json`, but the server now keeps its data in PostgreSQL. Before deploying to Cloud Run, set up a hosted PostgreSQL (e.g. Cloud SQL) and pass its `DATABASE_URL` to the service.

One-time setup:
1. Link a billing account to the project. The free tier covers normal use.
2. Run `~/development/google-cloud-sdk/bin/gcloud auth login`.

Then:
```bash
cd web
npm run users -- add <first-user>
./deploy.sh
```
The keys and the user list go into Google Secret Manager; the code upload never includes them. The service address is saved to `release-server-url.txt`. For later user changes, run `npm run users -- push`; no redeploy is needed.

## 4. Build the release app

```bash
cd mobile
./build_release.sh
```
This creates `release/card-scanner.apk`, with the server address and Google client built in, and no settings to enter. Send the file to users (WhatsApp, Drive, USB).

To test against a local server instead, run `BACKEND_URL=http://<this-pc-ip>:8000 ./build_release.sh`.

**Signing key:** the build is signed with `mobile/android/upload-keystore.jks` and `key.properties`. **Back them up.** Updates only install over the existing app when they're signed with the same key, and Google sign-in is registered to this key's SHA-1.

## Using the app

1. Log in with your username and password.
2. Tap **Connect Google Drive** and choose your Google account. This is needed once.
3. Tap the blue **scan** button in the middle of the bottom bar.
   - Pick the event under **Saving to** if you're at one.
   - Turn on **Front + back** for two-sided cards.
   - Take the photo, or choose one from the gallery.
4. On **Card scanned**, tap any quick tags and add a note by typing or with the mic. Then tap **Scan next**, or **Save & follow up** to open an AI-drafted WhatsApp or email message.
5. Use the tabs:
   - **Home:** today's priorities.
   - **Contacts:** search and filter by Hot leads, Follow-up due or a tag.
   - **Follow-ups:** everyone not yet followed up.
   - **Insights:** this week's hot leads, follow-ups and suggested next actions.

   Tap a contact to call them, message them, change their status or tags, or edit the note. The account menu (tap your initials on Home) has **My plan**, **Purchase history**, **My card**, **Open my Google Sheet**, **Disconnect Google** and **Log out**.

## Data (PostgreSQL)

Users, plans, payments, each user's scan allowance and the dashboard's usage counts are in PostgreSQL, at `DATABASE_URL` in `web/.env` (e.g. `postgres://postgres:password@localhost:5432/no-card`). Scanned cards are **not** stored on the server: they go to each user's own Google Sheet.

- **Tables are created automatically** the first time the server (or a script) connects. Later schema changes go at the end of `MIGRATIONS` in `web/lib/db.ts` and apply on the next start.
- **Tables:** `users`, `plans`, `accounts` (free scans used + current plan), `payments`, `settings`, `usage_users`, `usage_days`. Money is in paise (₹1 = 100).
- **Moving from the old JSON files:** `npm run db:import` copies `users.json`, `billing.json` and `stats.json` into the database. It's safe to run again (it never overwrites rows already there).
- **Back up** regularly, since this is payment data: `pg_dump "$DATABASE_URL" > nocard-$(date +%F).sql`

## Development

```bash
cd web && npm run typecheck        # there are no automated tests: test each feature by hand on the web and the phone
cd mobile && flutter analyze
```

### Running on a phone over USB (no APK to download)

1. On the phone: **Settings → About phone → Version**, tap **Build number** 7 times. Then **Additional settings → Developer options → USB debugging** on. (realme/OPPO: also turn on **Disable permission monitoring** if installs fail.)
2. Plug it in with USB mode **File transfer**, unlock it and tap **Allow** on the USB debugging prompt (tick **Always allow from this computer**).
3. Start the server (`cd web && npm run dev`), then:

```bash
cd mobile && ./dev.sh             # installs and opens the app; r = hot reload, R = restart, q = quit
cd mobile && ./dev.sh --release   # the real release build, installed over USB
cd mobile && ./dev.sh --wifi      # talks to the server over Wi-Fi, so it keeps working unplugged
```

By default the app reaches this computer's server through the USB cable (`adb reverse`), so it needs no Wi-Fi or tunnel, but only connects while plugged in. With `--wifi` it uses this computer's Wi-Fi address instead (phone on the same Wi-Fi; rebuild if the address changes). To point it elsewhere: `BACKEND_URL=https://… ./dev.sh`.

Builds from `dev.sh` are signed with the release key, so Google sign-in works and they install over the app from `build_release.sh` (data is kept).

Flutter, Java 21, cloudflared and the Google Cloud CLI are installed in `~/development`. To use them in new terminals, add this to `~/.bashrc`:

```bash
export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-21/bin:$HOME/development/google-cloud-sdk/bin:$PATH"
export JAVA_HOME="$HOME/development/jdk-21"
export ANDROID_HOME="$HOME/Android/Sdk"
```

### Card reading (Azure, OpenAI or Gemini)

The server picks the first one that is set up (`EXTRACTOR=azure`, `EXTRACTOR=openai` or `EXTRACTOR=gemini` forces one):
1. **Azure Document Intelligence + OpenAI:** `AZURE_DOCINTEL_ENDPOINT`, `AZURE_DOCINTEL_KEY` and `OPENAI_API_KEY`. Document Intelligence (`prebuilt-read`) reads the text, then OpenAI sorts it into the fields.
2. **OpenAI alone:** `OPENAI_API_KEY` (a normal key from platform.openai.com). The photo goes straight to `OPENAI_MODEL` (default `gpt-4.1-mini`), with no separate OCR.
3. **Google Gemini:** `GEMINI_API_KEY`.

Follow-up drafts are written by OpenAI (or Gemini when that's the reader). The startup message says which reader is in use.

To test on one photo: `npm run extract -- path/to/card.jpg`.


systemctl --user restart card-scanner    # after changing web/.env (e.g. adding the Azure keys) or the code
systemctl --user stop card-scanner       # stop it
systemctl --user start card-scanner      # start it again
systemctl --user status card-scanner     # is it running?
journalctl --user -u card-scanner -f     # watch its log (scans, errors); Ctrl+C to exit

npm run build && systemctl --user restart card-scanner
npm run dev



BACKEND_URL=https://scanner.sourcecube.io ./build_release.sh
