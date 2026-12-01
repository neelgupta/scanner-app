# Card Scanner

Photograph business cards and invitations with your phone. Azure AI reads the details (Document Intelligence OCR + Azure OpenAI) and each card is saved as a row in **your own** Google Sheet, with the photo in **your own** Google Drive.

```
mobile/   Flutter app: login, connect Google, scan, save, saved cards
backend/  Node + Express server: login + card reading (Azure). Stores no user data.
```

## How it works

- **The admin creates accounts.** There's no sign-up. Users log in with the username and password you give them.
- **Each user connects their own Google account in the app**, once. The app then creates a **Card Scanner** sheet (tab **Cards**) and a **Card Scanner Photos** folder in *their* Drive, and writes to them directly from the phone.
- **Limited Drive access.** The app uses Google's `drive.file` permission, so it can only see files it created, not the rest of the user's Drive.
- **The server only reads cards.** It checks the login, sends the photo to Azure and returns the fields. It never sees or stores anyone's sheet, photos or Google sign-in.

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

## 1. Backend

Requires Node 20 or later.

```bash
cd backend
npm install
cp .env.example .env        # fill in SESSION_SECRET and the AZURE_* settings
npm start                   # or: npm run online  (public address through Cloudflare)
```

`npm run online` uses a temporary trycloudflare.com address that changes on every restart. For a fixed address, create a named tunnel in the Cloudflare dashboard (Zero Trust > Networks > Tunnels) with a public hostname pointing at `http://localhost:8000`. Then put `CLOUDFLARE_TUNNEL_TOKEN` and `PUBLIC_URL` in `backend/.env`. `mobile/build_release.sh` uses `PUBLIC_URL` automatically.

### Managing users

```bash
npm run users -- add asha --name "Asha Patel"   # prints a generated password. Give it to the user.
npm run users -- reset-password asha
npm run users -- remove asha                    # locks them out immediately
npm run users -- list
npm run users -- push                           # after any change, when running on Cloud Run
```

Passwords are stored only as scrypt hashes in `backend/users.json`, which is git-ignored. A login lasts 30 days. Each user can do 60 scans per hour (`SCANS_PER_HOUR`).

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
cd backend
npm run users -- add <first-user>
./deploy.sh
```
The keys and the user list go into Google Secret Manager; the code upload never includes them. The service address is saved to `release-backend-url.txt`. For later user changes, run `npm run users -- push`; no redeploy is needed.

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
cd backend && npm test && npm run typecheck
cd mobile && flutter analyze && flutter test
cd mobile && flutter test test_preview --update-goldens   # renders the main screens to test_preview/out/*.png
```

Flutter, Java 21, cloudflared and the Google Cloud CLI are installed in `~/development`. To use them in new terminals, add this to `~/.bashrc`:

```bash
export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-21/bin:$HOME/development/google-cloud-sdk/bin:$PATH"
export JAVA_HOME="$HOME/development/jdk-21"
export ANDROID_HOME="$HOME/Android/Sdk"
```

### Card reading (Azure)

Each scan makes two Azure calls:
1. Azure AI Document Intelligence (`prebuilt-read`) reads the text from the photo.
2. An Azure OpenAI deployment sorts that text into the fields.

Settings in `backend/.env`: `AZURE_DOCINTEL_ENDPOINT`, `AZURE_DOCINTEL_KEY`, `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_KEY`, `AZURE_OPENAI_DEPLOYMENT`. See `.env.example` and `docs/Azure-details-required.pdf` for where to find each one. The startup message lists any that are missing.

To test on one photo: `npm run extract -- path/to/card.jpg`.


systemctl --user restart card-scanner    # after changing backend/.env (e.g. adding the Azure keys) or the code
systemctl --user stop card-scanner       # stop it
systemctl --user start card-scanner      # start it again
systemctl --user status card-scanner     # is it running?
journalctl --user -u card-scanner -f     # watch its log (scans, errors); Ctrl+C to exit