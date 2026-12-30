// The ONLY place the app-store links live. Pure module: also imported by scripts/qr.mjs.
//
// NoKard is not live on the stores yet, so these two are PLACEHOLDERS (well-formed store links that
// do not point at a published listing). To go live, set the env vars below (or edit the two
// defaults) and rebuild; the buttons, the QR codes and the JSON-LD all follow.
//   NEXT_PUBLIC_PLAY_STORE_URL   Google Play listing (Android)
//   NEXT_PUBLIC_APP_STORE_URL    Apple App Store listing (iPhone)
export const PLACEHOLDER_STORES = {
  android: 'https://play.google.com/store/apps/details?id=com.nokard.app',
  ios: 'https://apps.apple.com/app/nokard/id0000000000',
}

export function getStoreUrls(env = {}) {
  return {
    android: (env.NEXT_PUBLIC_PLAY_STORE_URL || '').trim() || PLACEHOLDER_STORES.android,
    ios: (env.NEXT_PUBLIC_APP_STORE_URL || '').trim() || PLACEHOLDER_STORES.ios,
  }
}
