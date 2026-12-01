#!/usr/bin/env bash
# Builds the release APK with the server address and Google sign-in client built in.
# Users log in with the username/password you create (npm run users -- add …) and connect their own Google Drive.
#
#   ./build_release.sh                       (after backend/deploy.sh)
#   BACKEND_URL=http://192.168.1.60:8000 ./build_release.sh    (test build against a local server)
#
# Needs mobile/google-web-client-id.txt containing the *Web* OAuth client ID (…apps.googleusercontent.com).
set -euo pipefail
cd "$(dirname "$0")"

export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-21/bin:$PATH"
export JAVA_HOME="${JAVA_HOME:-$HOME/development/jdk-21}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

die() { echo "✗ $*" >&2; exit 1; }

# Address order: BACKEND_URL env, then PUBLIC_URL in backend/.env (fixed Cloudflare tunnel), then Cloud Run's.
ENV_PUBLIC_URL="$(grep -E '^PUBLIC_URL=' ../backend/.env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '[:space:]' || true)"
BACKEND_URL="${BACKEND_URL:-${ENV_PUBLIC_URL:-$(cat ../release-backend-url.txt 2>/dev/null || true)}}"
[[ "$BACKEND_URL" == http* ]] || die "No server address. Run backend/deploy.sh first, or set BACKEND_URL=https://…"
WEB_CLIENT_ID="${GOOGLE_WEB_CLIENT_ID:-$(tr -d '[:space:]' < google-web-client-id.txt 2>/dev/null || true)}"
[[ "$WEB_CLIENT_ID" == *.apps.googleusercontent.com ]] \
  || die "Put the Web OAuth client ID in mobile/google-web-client-id.txt (see README: Google sign-in setup)."

code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "$BACKEND_URL/health" || true)"
[[ "$code" == 200 ]] || die "Server check failed ($BACKEND_URL/health returned ${code:-no answer})."

# One-time: create the release signing key. Back up android/upload-keystore.jks and android/key.properties!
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
