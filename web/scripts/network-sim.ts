/**
 * Test members for My network (development only): fake users placed around a point, some walking, some driving,
 * the rest sitting still. They show up in the app's My network map and the admin panel's Live map (marked TEST).
 *
 *   npm run network-sim -- --near <username>        around where that user is (their My network must be on)
 *   npm run network-sim -- --at 23.0225,72.5714     around a point (lat,lng)
 *
 *   --people 8      how many test members (default 8, at most 30)
 *   --moving 4      how many of them move: half walk (~5 km/h), half drive (~30 km/h) (default: half of them)
 *   --spread 3      they stay within this many km of the point (default 3)
 *   --every 3       seconds between moves (default 3)
 *   --phone +91…    the WhatsApp number they all share, to try sending (use your own; default: none)
 *   --once          place them and exit (no moving; they stay until `clear`)
 *   --keep          on Ctrl+C, leave them where they are (they drop off the map after 24 hours)
 *
 *   npm run network-sim -- clear                    removes every test member
 *
 * Test members are users named sim-1, sim-2…, with no password anyone knows. Stopping this (Ctrl+C) removes them,
 * unless --keep or --once was given.
 */
import { config } from "../lib/config";
import { postgres } from "../lib/db";
import { DEFAULT_KM, NetworkStore, SIM_PREFIX } from "../lib/network";
import { UserStore, normalizePhone } from "../lib/users";

const NAMES = [
  "Asha Patel", "Rohan Mehta", "Priya Shah", "Vikram Desai", "Neha Joshi", "Arjun Nair", "Kavya Iyer", "Rahul Verma",
  "Sneha Kulkarni", "Aditya Rao", "Meera Pillai", "Karan Malhotra", "Isha Gupta", "Nikhil Jain", "Pooja Reddy",
  "Siddharth Bose", "Ananya Das", "Varun Kapoor", "Riya Choudhary", "Manish Trivedi", "Divya Menon", "Harsh Vyas",
  "Tanvi Sinha", "Yash Agarwal", "Nisha Parekh", "Amit Banerjee", "Shreya Ghosh", "Kunal Bhatt", "Ritu Saxena",
  "Deepak Chauhan",
];

const db = postgres(config.databaseUrl);
const users = new UserStore(db);
const network = new NetworkStore(db);
const args = process.argv.slice(2);

function opt(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
function num(name: string, def: number, min: number, max: number): number {
  const v = opt(name);
  if (v == null) return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`--${name} must be a number from ${min} to ${max}.`);
  return n;
}

/** The point `meters` away from (lat, lng) in direction `heading` (degrees, 0 = north). */
function move(lat: number, lng: number, meters: number, heading: number): [number, number] {
  const h = (heading * Math.PI) / 180;
  return [lat + (meters * Math.cos(h)) / 111_320, lng + (meters * Math.sin(h)) / (111_320 * Math.cos((lat * Math.PI) / 180))];
}
function metersBetween(a: [number, number], b: [number, number]): number {
  const dLat = (b[0] - a[0]) * 111_320;
  const dLng = (b[1] - a[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180);
  return Math.hypot(dLat, dLng);
}
function headingTo(a: [number, number], b: [number, number]): number {
  const dLat = b[0] - a[0];
  const dLng = (b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180);
  return (Math.atan2(dLng, dLat) * 180) / Math.PI;
}

async function clear() {
  const rows = await db.query<{ id: string }>("select id from users where username like $1", [`${SIM_PREFIX}%`]);
  await db.query("delete from network where user_id = any($1::uuid[])", [rows.map((r) => r.id)]);
  await db.query("delete from users where username like $1", [`${SIM_PREFIX}%`]);
  console.log(`✓ Removed ${rows.length} test member${rows.length === 1 ? "" : "s"}.`);
}

async function center(): Promise<[number, number]> {
  const near = opt("near");
  const at = opt("at");
  if (at) {
    const [lat, lng] = at.split(",").map(Number);
    if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) throw new Error("--at should look like 23.0225,72.5714");
    return [lat, lng];
  }
  if (near) {
    const user = await users.find(near);
    if (!user) {
      // Usually the computer's login name was given instead of an app username: list the ones that would work.
      const on = await db.query<{ username: string; name: string | null }>(
        "select u.username, u.name from network n join users u on u.id = n.user_id where u.username not like $1 order by n.updated desc",
        [`${SIM_PREFIX}%`],
      );
      throw new Error(
        `No app user "${near}" (use the username you log in to the app with).` +
          (on.length
            ? ` These have My network on:\n${on.map((u) => `    ${u.username}${u.name ? `  (${u.name})` : ""}`).join("\n")}`
            : " Nobody has My network on yet: turn it on (Active) in the app first."),
      );
    }
    const loc = await network.mine(user.id);
    if (!loc) throw new Error(`${near} hasn't turned My network on. Turn it on in the app (Active), then run this again.`);
    return [loc.lat, loc.lng];
  }
  throw new Error("Say where: --near <username> (their My network must be on) or --at <lat>,<lng>. See the top of scripts/network-sim.ts.");
}

type Sim = { id: string; name: string; at: [number, number]; kind: "still" | "walk" | "drive"; heading: number };

async function run() {
  const people = Math.round(num("people", 8, 1, NAMES.length));
  const moving = Math.round(num("moving", Math.ceil(people / 2), 0, people));
  const spreadM = num("spread", 3, 0.1, 30) * 1000;
  const every = num("every", 3, 1, 60);
  const phoneArg = opt("phone");
  const phone = phoneArg ? normalizePhone(phoneArg) : null;
  if (phoneArg && !phone) throw new Error(`"${phoneArg}" isn't a valid mobile number.`);
  const origin = await center();

  const sims: Sim[] = [];
  for (let i = 0; i < people; i++) {
    const username = `${SIM_PREFIX}${i + 1}`;
    const name = `${NAMES[i]} (test)`;
    let user = await users.find(username);
    if (!user) {
      await users.setPassword(username, { name, create: true });
      user = (await users.find(username))!;
    }
    // Spread out evenly-ish: random direction, random distance up to the spread.
    const at = move(origin[0], origin[1], Math.sqrt(Math.random()) * spreadM, Math.random() * 360);
    const kind = i < moving ? (i % 2 === 0 ? "walk" : "drive") : "still";
    sims.push({ id: user.id, name, at, kind, heading: Math.random() * 360 });
    await network.share(user.id, at[0], at[1], phone, DEFAULT_KM);
  }
  const count = (k: Sim["kind"]) => sims.filter((s) => s.kind === k).length;
  console.log(
    `✓ ${people} test members around ${origin[0].toFixed(5)},${origin[1].toFixed(5)} (within ${spreadM / 1000} km): ` +
      `${count("walk")} walking, ${count("drive")} driving, ${count("still")} sitting still.`,
  );
  if (args.includes("--once")) return;

  console.log(`  Moving them every ${every} s. Watch: the app's My network, or the admin panel → Live map. Ctrl+C to stop and remove them.`);
  const speed = { still: 0, walk: 5 / 3.6, drive: 30 / 3.6 }; // m/s
  let stopping = false;
  process.on("SIGINT", () => (stopping = true));
  while (!stopping) {
    await new Promise((r) => setTimeout(r, every * 1000));
    for (const s of sims) {
      if (s.kind !== "still") {
        // Wander: a gentle turn each step; head back once past the edge.
        s.heading += (Math.random() - 0.5) * (s.kind === "walk" ? 50 : 30);
        if (metersBetween(origin, s.at) > spreadM) s.heading = headingTo(s.at, origin) + (Math.random() - 0.5) * 40;
        s.at = move(s.at[0], s.at[1], speed[s.kind] * every, s.heading);
      }
      // Still ones are sent too, as a phone with the app open would (keeps them "seen just now").
      await network.share(s.id, s.at[0], s.at[1], phone, DEFAULT_KM);
    }
  }
  if (args.includes("--keep")) {
    console.log("\nStopped. The test members stay where they are; remove them with: npm run network-sim -- clear");
  } else {
    console.log("\nStopped.");
    await clear();
  }
}

try {
  if (args[0] === "clear") await clear();
  else await run();
} catch (e) {
  console.error(`✗ ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
