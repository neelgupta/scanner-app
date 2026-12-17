/**
 * "Continue with Google": checks the ID token the app gets from Google Sign-In.
 *
 * The token is a JWT signed by Google. It's checked here without any library: the signature against Google's
 * public keys (fetched and cached), that it was issued by Google, for our OAuth client (GOOGLE_CLIENT_ID, the same
 * Web client ID the app is built with), hasn't expired, and has a verified email.
 */
import { createPublicKey, createVerify, webcrypto } from "node:crypto";

type JsonWebKey = webcrypto.JsonWebKey;
import { config } from "./config";

export type GoogleUser = { sub: string; email: string; name?: string; picture?: string };

export class GoogleAuthError extends Error {}

const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
let keys: { at: number; byKid: Map<string, JsonWebKey> } | null = null;

/** Google's current signing keys, cached for an hour (they rotate rarely; a new key id triggers a refresh). */
async function keyFor(kid: string): Promise<JsonWebKey | undefined> {
  const fresh = keys && Date.now() - keys.at < 3600_000;
  if (!fresh || !keys!.byKid.has(kid)) {
    const res = await fetch(CERTS_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new GoogleAuthError("Couldn't reach Google to check the sign-in. Try again.");
    const body = (await res.json()) as { keys?: (JsonWebKey & { kid?: string })[] };
    keys = { at: Date.now(), byKid: new Map((body.keys ?? []).map((k) => [k.kid ?? "", k])) };
  }
  return keys!.byKid.get(kid);
}

const part = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

/**
 * The OAuth client IDs a sign-in may be for: GOOGLE_CLIENT_ID (the app), plus the web client set in Settings → API
 * keys (the admin panel's "Sign in with Google" button).
 */
export function googleClientIds(): string[] {
  return [...new Set([...config.googleClientIds, config.google.webClientId].filter(Boolean))];
}

export async function verifyGoogleIdToken(idToken: string): Promise<GoogleUser> {
  const clientIds = googleClientIds();
  if (!clientIds.length) throw new GoogleAuthError("Google sign-in isn't set up on the server (GOOGLE_CLIENT_ID).");
  const pieces = idToken.split(".");
  if (pieces.length !== 3) throw new GoogleAuthError("Google sign-in failed. Try again.");
  const [h, p, sig] = pieces;
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = part(h);
    claims = part(p);
  } catch {
    throw new GoogleAuthError("Google sign-in failed. Try again.");
  }
  if (header.alg !== "RS256" || !header.kid) throw new GoogleAuthError("Google sign-in failed. Try again.");

  const jwk = await keyFor(header.kid);
  if (!jwk) throw new GoogleAuthError("Google sign-in failed. Try again.");
  const ok = createVerify("RSA-SHA256")
    .update(`${h}.${p}`)
    .verify(createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(sig, "base64url"));
  if (!ok) throw new GoogleAuthError("Google sign-in failed. Try again.");

  const now = Date.now() / 1000;
  const aud = claims.aud;
  if (!["accounts.google.com", "https://accounts.google.com"].includes(String(claims.iss))) throw new GoogleAuthError("Google sign-in failed. Try again.");
  if (typeof aud !== "string" || !clientIds.includes(aud)) throw new GoogleAuthError("This Google sign-in is for a different app.");
  if (typeof claims.exp !== "number" || claims.exp < now - 60) throw new GoogleAuthError("The Google sign-in expired. Try again.");
  if (typeof claims.sub !== "string" || typeof claims.email !== "string") throw new GoogleAuthError("Google didn't share the account's email.");
  if (claims.email_verified !== true && claims.email_verified !== "true") throw new GoogleAuthError("This Google account's email isn't verified.");

  return {
    sub: claims.sub,
    email: claims.email.toLowerCase(),
    name: typeof claims.name === "string" ? claims.name : undefined,
    picture: typeof claims.picture === "string" ? claims.picture : undefined,
  };
}
