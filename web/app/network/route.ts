import { HttpError, deps, json, limits, publicOrigin, readJson, requireUser, route } from "@/lib/http";
import { IDLE_MINUTES, SEEN_WITHIN_HOURS, type NearbyPerson } from "@/lib/network";
import { radiusKm, shareInput } from "@/lib/networkInput";
import { avatarUrl } from "@/lib/profile";

export const dynamic = "force-dynamic";

/**
 * My network: whether it's on for the user, where they were last seen, and the others who are on within `km`.
 * Off: nobody is listed (only someone who shares their own location can see the others).
 */
type Answer = {
  active: boolean;
  km: number;
  me: { lat: number; lng: number; updated: string } | null;
  people: Array<Omit<NearbyPerson, "username" | "photoV"> & { photoUrl: string | null }>;
};

async function answer(req: Request, userId: string, km: number): Promise<Response> {
  const me = await deps.network.mine(userId);
  const people = me ? await deps.network.nearby(userId, me.lat, me.lng, km) : [];
  const origin = publicOrigin(req);
  const body: Answer = {
    active: !!me,
    km,
    me,
    people: people.map(({ username, photoV, ...p }) => ({
      ...p,
      photoUrl: photoV == null ? null : avatarUrl(origin, username, photoV, deps.sessionSecret),
    })),
  };
  return json(body);
}

function limit(userId: string) {
  if (!limits.network(userId)) throw new HttpError(429, "Too many requests. Try again in a few minutes.");
}

/** ?km=5 (1–30): the people near where the user was last seen. */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  limit(user.id);
  return answer(req, user.id, radiusKm(new URL(req.url).searchParams.get("km")));
});

/** Turns My network on, or updates where the user is: { lat, lng, km?, phone? }. Answers like GET. */
export const PUT = route(async (req) => {
  const user = await requireUser(req);
  limit(user.id);
  const { lat, lng, km, phone } = shareInput(await readJson(req, 4 * 1024));
  const before = await deps.network.mine(user.id);
  await deps.network.share(user.id, lat, lng, phone, km);
  // Turned on, or back after a few minutes away: tell the others who are active nearby (in the background).
  const idle = !before || Date.now() - Date.parse(before.updated) > IDLE_MINUTES * 60_000;
  if (idle && !user.admin) void deps.push.nearbyAlert({ id: user.id, name: user.name?.trim() || user.username }, lat, lng, SEEN_WITHIN_HOURS);
  return answer(req, user.id, km);
});

/** Turns My network off: the user's location is forgotten. */
export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  await deps.network.stop(user.id);
  return answer(req, user.id, radiusKm(new URL(req.url).searchParams.get("km")));
});
