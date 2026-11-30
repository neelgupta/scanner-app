# Card Scanner

Photograph business cards and invitations with your phone. Google Gemini reads the details, you check and fix them, and each card is saved as a row in **your own** Google Sheet, with the photo in **your own** Google Drive.

```
mobile/   Flutter app: login, connect Google, scan, review, saved cards
backend/  Node + Express server: login + card reading (Gemini). Stores no user data.
```

## How it works

- **The admin creates accounts.** There's no sign-up. Users log in with the username and password you give them.
- **Each user connects their own Google account in the app**, once. The app then creates a **Card Scanner** sheet (tab **Cards**) and a **Card Scanner Photos** folder in *their* Drive, and writes to them directly from the phone.
- **Limited Drive access.** The app uses Google's `drive.file` permission, so it can only see files it created, not the rest of the user's Drive.
- **The server only reads cards.** It checks the login, sends the photo to Gemini and returns the fields. It never sees or stores anyone's sheet, photos or Google sign-in.

Sheet columns:

`Date | Name | Designation | Business | Address | City | State | Country | Zip Code | Website | Category | Social Media | Notes | Email1 | Email2 | Contact1 | Contact2 | Contact3 | Card`

How they're filled:
- **Date** is a real date and time.
- **Category** is the type of business, worked out by the AI.
- **Contact1–3 and Email1–2** hold the first three numbers and first two emails. Extras go into Notes.
- **Card** is a **View card** link to the photo in Drive.
- **Text** is stored as plain text, so `+91…` stays intact and nothing can run as a formula.

## 1. Backend

Requires Node 20 or later.

```bash
cd backend
npm install
cp .env.example .env        # fill in GEMINI_API_KEY and SESSION_SECRET
npm start                   # or: npm run online  (temporary public address for testing)
```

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
3. Tap **Scan a card** (or **Choose a photo**), check the details, then tap **Save to Google Sheet**.
4. **Saved cards** lists everything. Tap a card, then **View card photo**. The ⋮ menu has **Open my Google Sheet**, **Disconnect Google** and **Log out**.

## Development

```bash
cd backend && npm test && npm run typecheck
cd mobile && flutter analyze && flutter test
```

Flutter, Java 21, cloudflared and the Google Cloud CLI are installed in `~/development`. To use them in new terminals, add this to `~/.bashrc`:

```bash
export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-21/bin:$HOME/development/google-cloud-sdk/bin:$PATH"
export JAVA_HOME="$HOME/development/jdk-21"
export ANDROID_HOME="$HOME/Android/Sdk"
```

Each scan is one Gemini API call. It tries `gemini-2.5-flash` first and falls back to `gemini-3.5-flash` when that model is busy (set with `GEMINI_MODEL`).
