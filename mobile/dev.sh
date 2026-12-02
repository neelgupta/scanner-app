#!/usr/bin/env bash
# Runs the app on the phone plugged in over USB, with hot reload. No APK to download.
#
#   ./dev.sh              debug build that updates itself: every time a .dart file in lib/ is saved, the app on
#                         the phone hot-reloads (about a second). Keys still work: r reload, R restart, q quit.
#                         Changes to pubspec.yaml, android/ or main() need a restart (R) or running this again.
#   ./dev.sh --release    release build installed over USB (fast, like the real app; no hot reload)
#   ./dev.sh --wifi       app talks to the server over Wi-Fi, so it keeps working unplugged (same Wi-Fi only)
#                         (combine: ./dev.sh --wifi --release)
#
# The phone needs Developer options > USB debugging on, and "Allow" tapped on the prompt it shows.
# By default the app talks to this computer's server through the USB cable (adb reverse: localhost on the
# phone = this computer), so it needs no Wi-Fi or tunnel, but only connects while the phone is plugged in.
# To use another server instead: BACKEND_URL=https://… ./dev.sh
# The server must be running: the card-scanner service, or cd web && npm run dev
set -euo pipefail
cd "$(dirname "$0")"

export PATH="$HOME/development/flutter/bin:$HOME/development/jdk-21/bin:$HOME/Android/Sdk/platform-tools:$PATH"
export JAVA_HOME="${JAVA_HOME:-$HOME/development/jdk-21}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

die() { echo "✗ $*" >&2; exit 1; }

WIFI=0
if [[ "${1:-}" == --wifi ]]; then WIFI=1; shift; fi
command -v flutter >/dev/null || die "Flutter isn't installed in ~/development/flutter (see README: Development)."

# The phone: exactly one, and it has allowed this computer.
adb start-server >/dev/null 2>&1
devices="$(adb devices | tail -n +2 | grep -v '^\s*$' || true)"
[[ -n "$devices" ]] || die "No phone found. Plug it in, turn on Developer options > USB debugging, and set USB mode to File transfer."
if grep -q unauthorized <<<"$devices"; then
  die "The phone hasn't allowed this computer yet. Unlock it, tap \"Allow\" on the USB debugging prompt (tick \"Always allow\"), then run this again."
fi
serial="$(awk '$2 == "device" { print $1; exit }' <<<"$devices")"
[[ -n "$serial" ]] || die "The phone isn't ready (adb says: $devices)."

WEB_CLIENT_ID="${GOOGLE_WEB_CLIENT_ID:-$(tr -d '[:space:]' < google-web-client-id.txt 2>/dev/null || true)}"
if [[ -z "${BACKEND_URL:-}" ]]; then
  PORT="$(grep -E '^PORT=' ../web/.env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "[:space:]\"'" || true)"
  PORT="${PORT:-8000}"
  if [[ $WIFI == 1 ]]; then
    # This computer's address on the network (the phone must be on the same Wi-Fi). Rebuild if it changes.
    ip="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')"
    [[ -n "$ip" ]] || die "Couldn't find this computer's network address."
    BACKEND_URL="http://$ip:$PORT"
  else
    adb -s "$serial" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null || die "Couldn't connect the phone to port $PORT over USB."
    BACKEND_URL="http://localhost:$PORT"
  fi
fi

code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$BACKEND_URL/health" || true)"
[[ "$code" == 200 ]] \
  || echo "! $BACKEND_URL/health returned ${code:-no answer}. Start the server: systemctl --user start card-scanner (or cd web && npm run dev)" >&2

# Hot reload on save (debug builds only): watch lib/ and signal the running `flutter run` (SIGUSR1 = reload).
PIDFILE="build/.flutter-run.pid"
mkdir -p build && rm -f "$PIDFILE"
if [[ " $* " != *" --release "* && " $* " != *" --profile "* && " $* " != *" --no-resident "* ]]; then
  (
    stamp="build/.reload-stamp"
    touch "$stamp"
    # $$ is this script, which becomes `flutter run` below (exec), so this stops when it does.
    while kill -0 $$ 2>/dev/null; do
      sleep 1
      [[ -s "$PIDFILE" ]] || continue
      if [[ -n "$(find lib -name '*.dart' -newer "$stamp" -print -quit 2>/dev/null)" ]]; then
        touch "$stamp"
        kill -USR1 "$(cat "$PIDFILE")" 2>/dev/null && echo "↻ Saved: hot reloading…"
      fi
    done
  ) &
  echo "→ Hot reload on save is on: edit anything in mobile/lib and it shows on the phone."
fi

echo "→ Running on $(adb -s "$serial" shell getprop ro.product.model | tr -d '\r') against $BACKEND_URL"
exec flutter run -d "$serial" --pid-file "$PIDFILE" \
  --dart-define=BACKEND_URL="$BACKEND_URL" \
  --dart-define=GOOGLE_WEB_CLIENT_ID="$WEB_CLIENT_ID" \
  "$@"
