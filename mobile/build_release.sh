#!/usr/bin/env bash
# Builds the release APK with the server address and Google sign-in client built in.
# Users log in with the username/password you create (npm run users -- add …) and connect their own Google Drive.
#
#   ./build_release.sh                       (after web/deploy.sh)
#   BACKEND_URL=http://192.168.1.60:8000 ./build_release.sh    (test build against a local server)
#
# Needs mobile/google-web-client-id.txt containing the *Web* OAuth client ID (…apps.googleusercontent.com).
set -euo pipefail
cd "$(dirname "$0")"

export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-21/bin:$PATH"
export JAVA_HOME="${JAVA_HOME:-$HOME/development/jdk-21}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

die() { echo "✗ $*" >&2; exit 1; }

# Address order: BACKEND_URL env, then PUBLIC_URL in web/.env (fixed Cloudflare tunnel), then Cloud Run's.
ENV_PUBLIC_URL="$(grep -E '^PUBLIC_URL=' ../web/.env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "[:space:]\"'" || true)"
BACKEND_URL="${BACKEND_URL:-${ENV_PUBLIC_URL:-$(cat ../release-server-url.txt 2>/dev/null || true)}}"
[[ "$BACKEND_URL" == http* ]] || die "No server address. Either:
  BACKEND_URL=https://scanner.sourcecube.io ./build_release.sh      (this build only)
  echo https://scanner.sourcecube.io > ../release-server-url.txt    (remembered on this computer)
  or PUBLIC_URL=https://… in web/.env (on the live server)"
WEB_CLIENT_ID="${GOOGLE_WEB_CLIENT_ID:-$(tr -d '[:space:]' < google-web-client-id.txt 2>/dev/null || true)}"
[[ "$WEB_CLIENT_ID" == *.apps.googleusercontent.com ]] \
  || die "Put the Web OAuth client ID in mobile/google-web-client-id.txt (see README: Google sign-in setup)."

code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "$BACKEND_URL/health" || true)"
[[ "$code" == 200 ]] || die "Server check failed ($BACKEND_URL/health returned ${code:-no answer})."

# The release signing key: android/key.properties + android/upload-keystore.jks (not in git; back them up!).
# Every release must use the same key: Android won't update an app signed with another one, and Google sign-in is
# registered with this key's fingerprint. So a missing key is an error, not something to make again; only for the
# very first release: NEW_SIGNING_KEY=1 ./build_release.sh
if [[ ! -f android/key.properties && "${NEW_SIGNING_KEY:-}" != 1 ]]; then
  die "The release signing key is missing (android/key.properties and android/upload-keystore.jks).
  Copy both files from the computer that built the earlier releases into mobile/android/.
  (A new key would stop existing installs from updating and break Google sign-in.)"
fi
if [[ ! -f android/key.properties ]]; then
  echo "→ Creating release signing key (one-time)…"
  PASS="$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 24)"
  keytool -genkeypair -v -keystore android/upload-keystore.jks -storetype PKCS12 -keyalg RSA -keysize 2048 \
    -validity 10000 -alias upload -storepass "$PASS" -keypass "$PASS" -dname "CN=Card Scanner" >/dev/null 2>&1
  printf 'storeFile=../upload-keystore.jks\nstorePassword=%s\nkeyAlias=upload\nkeyPassword=%s\n' "$PASS" "$PASS" > android/key.properties
  chmod 600 android/key.properties android/upload-keystore.jks
fi

echo "→ Building release APK for $BACKEND_URL …"
flutter build apk --release --dart-define=BACKEND_URL="$BACKEND_URL" --dart-define=GOOGLE_WEB_CLIENT_ID="$WEB_CLIENT_ID"

mkdir -p ../release
cp build/app/outputs/flutter-apk/app-release.apk ../release/card-scanner.apk
echo
echo "✓ release/card-scanner.apk is ready. Send it to the phone (WhatsApp, Drive, USB) and install."
