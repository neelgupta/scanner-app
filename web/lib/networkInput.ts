/** Reading My network requests (app/network). Kept apart from network.ts, which http.ts imports. */
import { HttpError } from "./http";
import { DEFAULT_KM, MAX_KM, MIN_KM } from "./network";
import { normalizePhone } from "./users";

/** The distance asked for, in whole km: 1–30 (5 when not given). */
export function radiusKm(raw: unknown): number {
  if (raw == null || raw === "") return DEFAULT_KM;
  const km = Math.round(Number(raw));
  if (!Number.isFinite(km) || km < MIN_KM || km > MAX_KM) {
    throw new HttpError(400, `Choose a distance from ${MIN_KM} to ${MAX_KM} km.`);
  }
  return km;
}

/** { lat, lng, km?, phone? } from the app: where the user is now, and the WhatsApp number they share. */
export function shareInput(body: unknown): { lat: number; lng: number; km: number; phone: string | null } {
  const b = (body ?? {}) as { lat?: unknown; lng?: unknown; km?: unknown; phone?: unknown };
  const lat = typeof b.lat === "number" ? b.lat : NaN;
  const lng = typeof b.lng === "number" ? b.lng : NaN;
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) {
    throw new HttpError(400, "Your location couldn't be read. Try again.");
  }
  // A number that isn't valid is left out (the account's mobile number is used then), not refused.
  const phone = typeof b.phone === "string" && b.phone.trim() ? normalizePhone(b.phone) : null;
  return { lat, lng, km: radiusKm(b.km), phone };
}
