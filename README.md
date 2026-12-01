# Card Scanner

Photograph business cards and invitations with your phone. Azure AI reads the details (Document Intelligence OCR + Azure OpenAI) and each card is saved as a row in **your own** Google Sheet, with the photo in **your own** Google Drive.

```
mobile/   Flutter app: login, connect Google, scan, save, saved cards
web/      Next.js app: admin panel (web) + API for the phone app (login, card reading, drafts, My card). Stores no user data.
```

## How it works

- **The admin creates accounts** in the admin panel (`/admin`) or with `npm run users`. There's no sign-up. Users log in with the username and password you give them.
- **Each user connects their own Google account in the app**, once. The app then creates a **Card Scanner** sheet (tab **Cards**) and a **Card Scanner Photos** folder in *their* Drive, and writes to them directly from the phone.
- **Limited Drive access.** The app uses Google's `drive.file` permission, so it can only see files it created, not the rest of the user's Drive.
- **The server only reads cards.** It checks the login, sends the photo to Azure (or Gemini) and returns the fields. It never sees or stores anyone's sheet, photos or Google sign-in.

Sheet columns:

`Date | Name | Designation | Business | Address | City | State | Country | Zip Code | Website | Category | Social Media | Notes | Email1 | Email2 | Contact1 | Contact2 | Contact3 | Card | Card Back | Event | Tags | Status | Conversation Note`

The last five columns were added with the NoCard design. They're added to an older sheet's header automatically the first time the new app saves to it.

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
  test/                     vitest tests (call the route handlers directly)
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

**Public address:** Tailscale Funnel forwards `https://card-scanner.tail3994d8.ts.net` to port 8000 (see `PUBLIC_URL` in `.env`). Alternatively, `npm run online` starts the server plus a Cloudflare tunnel: a temporary trycloudflare.com address, or a fixed one with `CLOUDFLARE_TUNNEL_TOKEN` + `PUBLIC_URL`.

**On this computer** the server runs as a background service (`~/.config/systemd/user/card-scanner.service`, runs `next start -p 8000`). After changing code: `npm run build && systemctl --user restart card-scanner`.

### Admin panel

Open `https://card-scanner.tail3994d8.ts.net/admin` (or `http://localhost:8000/admin`) and log in with the **admin** account. The sidebar has two pages:

- **Dashboard** (`/admin`): pick a date range (today, last 7 / 14 / 30 / 90 days, or a custom range up to 120 days back; it's kept in the address, e.g. `/admin?range=30d`). It shows app users, active users, scans and scans that couldn't be read, AI drafts, the busiest day, scans per day, per-user activity, and server status. **Export CSV** downloads the daily totals or the per-user activity for the chosen range (opens in Excel or Google Sheets). The server keeps **counts only** in `web/stats.json`, which is git-ignored; card details never leave each user's Google Sheet.
- **Users** (`/admin/users`), where you can:
- add a user (the password is generated and shown once, or set your own)
- reset a password (this signs that user out on every phone)
- rename a user
- remove a user (they're signed out immediately)

Users created here are app users. The only admin is the panel login made by the seeder: set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `web/.env`, then run:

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
npm run users -- push                           # after any change, when running on Cloud Run
```

Passwords are stored only as scrypt hashes in `web/users.json`, which is git-ignored. A login lasts 30 days. Each user can do 60 scans per hour (`SCANS_PER_HOUR`).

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
   - **Insights:** the weekly goal and suggested next actions.

   Tap a contact to call them, message them, change their status or tags, or edit the note. The account menu (tap your initials on Home) has **Open my Google Sheet**, **Weekly goal**, **Disconnect Google** and **Log out**.

## Development

```bash
cd web && npm test && npm run typecheck
cd mobile && flutter analyze && flutter test
cd mobile && flutter test test_preview --update-goldens   # renders the main screens to test_preview/out/*.png
```

Flutter, Java 21, cloudflared and the Google Cloud CLI are installed in `~/development`. To use them in new terminals, add this to `~/.bashrc`:

```bash
export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-21/bin:$HOME/development/google-cloud-sdk/bin:$PATH"
export JAVA_HOME="$HOME/development/jdk-21"
export ANDROID_HOME="$HOME/Android/Sdk"
```

### Card reading (Azure, with Gemini as a fallback)

The server uses Azure when all five AZURE_* settings are filled in, and Google Gemini (`GEMINI_API_KEY`) otherwise. `EXTRACTOR=azure` or `EXTRACTOR=gemini` forces one. With Azure, each scan makes two calls:
1. Azure AI Document Intelligence (`prebuilt-read`) reads the text from the photo.
2. An Azure OpenAI deployment sorts that text into the fields.

Settings in `web/.env`: `AZURE_DOCINTEL_ENDPOINT`, `AZURE_DOCINTEL_KEY`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_KEY`, `AZURE_OPENAI_DEPLOYMENT`. See `.env.example` for where to find each one. The startup message lists any that are missing.

To test on one photo: `npm run extract -- path/to/card.jpg`.


systemctl --user restart card-scanner    # after changing web/.env (e.g. adding the Azure keys) or the code
systemctl --user stop card-scanner       # stop it
systemctl --user start card-scanner      # start it again
systemctl --user status card-scanner     # is it running?
journalctl --user -u card-scanner -f     # watch its log (scans, errors); Ctrl+C to exit

npm run build && systemctl --user restart card-scanner
npm run dev