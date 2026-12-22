/**
 * "My network" in the app: users who turn it on share where they are, and see the others who did within a distance
 * they choose (1–30 km). Only someone who is on can see the others. A location older than SEEN_WITHIN_HOURS isn't
 * shown (the app updates it whenever it's opened while on), and removed users never are.
 */
import type { Db } from "./db";

export const MIN_KM = 1;
export const MAX_KM = 30;
export const DEFAULT_KM = 5;

/** A location this old isn't shown to anyone: that person hasn't opened the app here since. */
export const SEEN_WITHIN_HOURS = 24;

/**
 * Turning My network on, or coming back to the app after this many minutes away, counts as "becoming active": the
 * others nearby are told. The app updates the location every minute while the map is open, so staying on it never
 * counts again. Set NEARBY_IDLE_MINUTES to change it.
 */
export const IDLE_MINUTES = Math.max(1, Number(process.env.NEARBY_IDLE_MINUTES) || 5);

/** The most people one answer lists (the nearest). */
export const MAX_PEOPLE = 300;

export type MyLocation = { lat: number; lng: number; updated: string };

export type NearbyPerson = {
  /** The user's permanent id (not their username, which is their login). */
  id: string;
  username: string;
  name: string;
  phone: string | null;
  lat: number;
  lng: number;
  /** From the asking user, rounded to 0.1 km. */
  km: number;
  updated: string;
  /** When their photo last changed (ms), or null without one. */
  photoV: number | null;
};

/** Usernames the test simulator (npm run network-sim) makes; the admin Live map marks them as tests. */
export const SIM_PREFIX = "sim-";

/** Everyone who is active, for the admin panel's Live map. */
export type ActiveMember = {
  id: string;
  username: string;
  name: string;
  phone: string | null;
  lat: number;
  lng: number;
  updated: string;
  /** Not seen within SEEN_WITHIN_HOURS: the app doesn't show them to anyone. */
  stale: boolean;
  test: boolean;
};

export class NetworkStore {
  constructor(private db: Db) {}

  /** Where the user was last seen, or null when My network is off for them. */
  async mine(userId: string): Promise<MyLocation | null> {
    const [r] = await this.db.query("select lat, lng, updated from network where user_id = $1", [userId]);
    return r ? { lat: r.lat, lng: r.lng, updated: new Date(r.updated).toISOString() } : null;
  }

  /** Turns My network on (or keeps it on) at this place. `phone` null: use the account's mobile number. */
  async share(userId: string, lat: number, lng: number, phone: string | null, km: number): Promise<void> {
    await this.db.query(
      `insert into network (user_id, lat, lng, phone, km) values ($1, $2, $3, $4, $5)
       on conflict (user_id) do update set lat = $2, lng = $3, phone = $4, km = $5, updated = now()`,
      [userId, lat, lng, phone, km],
    );
  }

  /** Turns My network off: the user's location is forgotten and nobody sees them. */
  async stop(userId: string): Promise<void> {
    await this.db.query("delete from network where user_id = $1", [userId]);
  }

  /** Every active user (stale ones too), most recently seen first. */
  async all(): Promise<ActiveMember[]> {
    const rows = await this.db.query(
      `select u.id, u.username, coalesce(nullif(btrim(u.name), ''), u.username) as name,
              coalesce(n.phone, u.phone) as phone, n.lat, n.lng, n.updated,
              n.updated <= now() - make_interval(hours => $1::int) as stale
       from network n join users u on u.id = n.user_id and u.removed_at is null
       order by n.updated desc`,
      [SEEN_WITHIN_HOURS],
    );
    return rows.map((r) => ({
      id: r.id,
      username: r.username,
      name: r.name,
      phone: r.phone ?? null,
      lat: r.lat,
      lng: r.lng,
      updated: new Date(r.updated).toISOString(),
      stale: !!r.stale,
      test: r.username.startsWith(SIM_PREFIX),
    }));
  }

  /** The other users who are on, seen recently, within `km` of (lat, lng): nearest first. */
  async nearby(userId: string, lat: number, lng: number, km: number): Promise<NearbyPerson[]> {
    // Haversine distance on a 6371 km Earth; the latitude band (1° ≈ 111 km) lets the index skip far-away rows.
    const rows = await this.db.query(
      `with q as (select $2::float8 as lat, $3::float8 as lng)
       select * from (
         select u.id, u.username, coalesce(nullif(btrim(u.name), ''), u.username) as name,
                coalesce(n.phone, u.phone) as phone, n.lat, n.lng, n.updated, p.updated as photo_updated,
                12742 * asin(least(1, sqrt(
                  power(sin(radians(n.lat - q.lat) / 2), 2) +
                  cos(radians(q.lat)) * cos(radians(n.lat)) * power(sin(radians(n.lng - q.lng) / 2), 2)
                ))) as km
         from q, network n
         join users u on u.id = n.user_id and u.removed_at is null
         left join user_photos p on p.username = u.username
         where n.user_id <> $1::uuid
           and n.updated > now() - make_interval(hours => $6::int)
           and n.lat between q.lat - $5::float8 and q.lat + $5::float8
       ) t
       where km <= $4::float8
       order by km
       limit $7::int`,
      [userId, lat, lng, km, km / 111 + 0.01, SEEN_WITHIN_HOURS, MAX_PEOPLE],
    );
    return rows.map((r) => ({
      id: r.id,
      username: r.username,
      name: r.name,
      phone: r.phone ?? null,
      lat: r.lat,
      lng: r.lng,
      km: Math.round(r.km * 10) / 10,
      updated: new Date(r.updated).toISOString(),
      photoV: r.photo_updated ? new Date(r.photo_updated).getTime() : null,
    }));
  }
}
