import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { deps, resetLimits } from "../lib/http";
import { request } from "./client";
import { encodeCard } from "../lib/card";
import type { Draft, DraftIn } from "../lib/draft";
import { ExtractionError } from "../lib/extract";
import { CardDataInput, type CardData } from "../lib/schema";
import { createSession, readSession } from "../lib/session";
import { generatePassword, UserStore } from "../lib/users";
import { StatsStore, dayKey } from "../lib/stats";

const SECRET = "test-session-secret";
const CARD = CardDataInput.parse({ name: "Asha Patel", business: "Acme Pvt Ltd", phones: ["+919876543210"] });

let dir: string;
let users: UserStore;
let extractImpl: (jpeg: Buffer, back?: Buffer) => Promise<CardData>;
let draftImpl: (input: DraftIn) => Promise<Draft>;
let password: string;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cards-"));
  users = new UserStore(path.join(dir, "users.json"));
  password = await users.setPassword("asha", { name: "Asha Patel", create: true });
  extractImpl = async () => CARD;
  draftImpl = async (input) => ({ subject: null, message: `Hi ${input.contact.name}` });
  Object.assign(deps, {
    users,
    stats: new StatsStore(path.join(dir, "stats.json")),
    sessionSecret: SECRET,
    extract: (j: Buffer, b?: Buffer) => extractImpl(j, b),
    draft: (i: DraftIn) => draftImpl(i),
    scansPerHour: 3,
    apkPath: path.join(dir, "missing.apk"),
  });
  resetLimits();
});

const png = () => sharp({ create: { width: 2400, height: 1400, channels: 3, background: "white" } }).png().toBuffer();
const login = (u = "asha", p = password) => request().post("/login").send({ username: u, password: p });
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

describe("UserStore", () => {
  it("stores only a hash, verifies passwords, and is case-insensitive on username", async () => {
    const raw = fs.readFileSync(path.join(dir, "users.json"), "utf8");
    expect(raw).not.toContain(password);
    expect(await users.verify("ASHA ", password)).toMatchObject({ username: "asha", name: "Asha Patel" });
    expect(await users.verify("asha", "wrong-password")).toBeNull();
    expect(await users.verify("nobody", password)).toBeNull();
  });

  it("refuses duplicates and bad usernames; resets and removes", async () => {
    await expect(users.setPassword("asha", { create: true })).rejects.toThrow(/already exists/);
    await expect(users.setPassword("a b", { create: true })).rejects.toThrow(/Username/);
    const newPw = await users.setPassword("asha", { create: false });
    expect(await users.verify("asha", password)).toBeNull();
    expect(await users.verify("asha", newPw)).not.toBeNull();
    expect(users.remove("asha")).toBe(true);
    expect(users.list()).toEqual([]);
  });

  it("generates readable passwords", () => {
    expect(generatePassword()).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
  });
});

describe("sessions", () => {
  it("round-trips, and rejects tampering and expiry", () => {
    const t = createSession("asha", SECRET);
    expect(readSession(t, SECRET)).toBe("asha");
    expect(readSession(t, "other-secret")).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ u: "admin", exp: 9e9 })).toString("base64url");
    expect(readSession(`${forged}.${sig}`, SECRET)).toBeNull();
    expect(readSession(`${body}.${sig}.x`, SECRET)).toBeNull();
    expect(readSession(t, SECRET, Date.now() + 31 * 86400 * 1000)).toBeNull();
  });
});

describe("login", () => {
  it("returns a session token and the user's name", async () => {
    const r = await login();
    expect(r.status).toBe(200);
    expect(r.body.user).toEqual({ username: "asha", name: "Asha Patel", admin: false });
    expect(readSession(r.body.token, SECRET)).toBe("asha");
    const me = await request().get("/me").set(bearer(r.body.token));
    expect(me.body.username).toBe("asha");
  });

  it("rejects a wrong password or unknown user with the same message", async () => {
    const a = await login("asha", "nope-nope");
    const b = await login("ghost", "nope-nope");
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(a.body.detail).toBe(b.body.detail);
  });

  it("slows down password guessing", async () => {
    for (let i = 0; i < 10; i++) await login("asha", "wrong-guess");
    const r = await login();
    expect(r.status).toBe(429);
  });

  it("locks out a removed user immediately", async () => {
    const { token } = (await login()).body;
    users.remove("asha");
    expect((await request().get("/me").set(bearer(token))).status).toBe(401);
  });

  it("requires a valid session for everything except /health, /login and /app.apk", async () => {
    expect((await request().get("/health")).status).toBe(200);
    expect((await request().get("/me")).status).toBe(401);
    expect((await request().post("/scan")).status).toBe(401);
    expect((await request().get("/me").set(bearer("garbage.token"))).status).toBe(401);
  });
});

describe("POST /scan", () => {
  it("returns extracted fields for a logged-in user, resized to 1600px", async () => {
    const { token } = (await login()).body;
    let size = 0;
    extractImpl = async (jpeg) => {
      const m = await sharp(jpeg).metadata();
      size = Math.max(m.width!, m.height!);
      return CARD;
    };
    const r = await request().post("/scan").set(bearer(token)).attach("image", await png(), "card.png");
    expect(r.status).toBe(200);
    expect(r.body.fields.name).toBe("Asha Patel");
    expect(size).toBe(1600);
  });

  it("rejects a non-image and passes through AI errors", async () => {
    const { token } = (await login()).body;
    const bad = await request().post("/scan").set(bearer(token)).attach("image", Buffer.from("nope"), "x.jpg");
    expect(bad.status).toBe(400);
    extractImpl = async () => {
      throw new ExtractionError("The AI service is very busy right now. Try again in a minute.", 503);
    };
    const busy = await request().post("/scan").set(bearer(token)).attach("image", await png(), "card.png");
    expect(busy.status).toBe(503);
  });

  it("passes the back side too when sent", async () => {
    const { token } = (await login()).body;
    let gotBack = false;
    extractImpl = async (_front, back) => {
      gotBack = !!back && (await sharp(back).metadata()).format === "jpeg";
      return CARD;
    };
    const r = await request()
      .post("/scan")
      .set(bearer(token))
      .attach("image", await png(), "front.png")
      .attach("back", await png(), "back.png");
    expect(r.status).toBe(200);
    expect(gotBack).toBe(true);
  });

  it("limits scans per user per hour", async () => {
    const { token } = (await login()).body;
    const statuses = [];
    for (let i = 0; i < 4; i++)
      statuses.push((await request().post("/scan").set(bearer(token)).attach("image", await png(), "c.png")).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});

describe("POST /draft", () => {
  it("needs a login, validates input and returns the draft", async () => {
    expect((await request().post("/draft").send({})).status).toBe(401);
    const { token } = (await login()).body;
    expect((await request().post("/draft").set(bearer(token)).send({ channel: "fax" })).status).toBe(400);
    let got: DraftIn | undefined;
    draftImpl = async (input) => {
      got = input;
      return { subject: null, message: "Hi Amit, great meeting you." };
    };
    const r = await request()
      .post("/draft")
      .set(bearer(token))
      .send({ channel: "whatsapp", contact: { name: "Amit Sharma" }, note: "Needs a quote", tags: ["Hot lead"] });
    expect(r.status).toBe(200);
    expect(r.body.message).toBe("Hi Amit, great meeting you.");
    expect(got?.contact.name).toBe("Amit Sharma");
    expect(got?.sender).toEqual({});
  });
});

describe("My card page", () => {
  it("serves a public contact page and vCard from the link, escaping HTML", async () => {
    const d = encodeCard({ n: "Rahul <b>Verma</b>", t: "Head of Sales", c: "Acme, Inc", p: "+91 98765 43210", e: "rahul@acme.in" });
    const page = await request().get(`/card?d=${d}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain("Rahul &lt;b&gt;Verma&lt;/b&gt;");
    expect(page.text).not.toContain("<b>Verma");
    expect(page.text).toContain("https://wa.me/919876543210");
    const vcf = await request().get(`/card.vcf?d=${d}`);
    expect(vcf.status).toBe(200);
    expect(vcf.headers["content-type"]).toContain("text/vcard");
    expect(vcf.text).toContain("ORG:Acme\\, Inc");
    expect(vcf.text).toContain("TEL;TYPE=CELL:+91 98765 43210");
    expect((await request().get("/card?d=garbage")).status).toBe(404);
  });
});

describe("admin panel", () => {
  const api = (method: "get" | "post" | "patch" | "delete", path: string, token: string) =>
    request()[method](`/admin/api${path}`).set(bearer(token));

  async function adminToken() {
    users.update("asha", { admin: true });
    return (await login()).body.token as string;
  }

  it("refuses non-admins and logged-out requests", async () => {
    const { token } = (await login()).body;
    expect((await request().get("/admin/api/users")).status).toBe(401);
    expect((await api("get", "/users", token)).status).toBe(403);
  });

  it("creates users, shows their password once, renames, promotes and removes", async () => {
    const t = await adminToken();
    expect((await request().get("/me").set(bearer(t))).body.admin).toBe(true);

    const created = await api("post", "/users", t).send({ username: "Ravi", name: "Ravi Shah" });
    expect(created.status).toBe(201);
    expect(created.body.username).toBe("ravi");
    expect(created.body.password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect((await login("ravi", created.body.password)).status).toBe(200);
    expect((await api("post", "/users", t).send({ username: "ravi" })).status).toBe(400); // duplicate
    expect((await api("post", "/users", t).send({ username: "neha", password: "short" })).status).toBe(400);

    deps.stats.record("ravi", "seen");
    const list = (await api("get", "/users", t)).body.users;
    expect(list.find((u: { username: string }) => u.username === "ravi").lastSeen).toBeTruthy();
    expect(list.map((u: { username: string }) => u.username)).toEqual(["asha", "ravi"]);
    expect(JSON.stringify(list)).not.toContain("hash");

    // Only the name can change: admin access can't be given from the panel (only `npm run seed` makes admins).
    expect((await api("patch", "/users/ravi", t).send({ name: "Ravi K Shah", admin: true })).status).toBe(200);
    expect(users.find("ravi")?.name).toBe("Ravi K Shah");
    expect(users.find("ravi")?.admin).toBeUndefined();
    expect((await api("post", "/users", t).send({ username: "sneha", admin: true })).status).toBe(201);
    expect(users.find("sneha")?.admin).toBeUndefined();
    expect((await api("delete", "/users/ravi", t)).status).toBe(200);
    expect(users.find("ravi")).toBeUndefined();
    expect((await api("delete", "/users/nobody", t)).status).toBe(404);
  });

  it("a password reset signs out that user's existing logins", async () => {
    const t = await adminToken();
    const pw = (await api("post", "/users", t).send({ username: "ravi" })).body.password;
    const old = (await login("ravi", pw)).body.token;
    expect((await request().get("/me").set(bearer(old))).status).toBe(200);
    await new Promise((r) => setTimeout(r, 5));
    const reset = await api("post", "/users/ravi/reset-password", t).send({});
    expect(reset.status).toBe(200);
    expect((await request().get("/me").set(bearer(old))).status).toBe(401);
    expect((await login("ravi", reset.body.password)).status).toBe(200);
  });

  it("doesn't let you remove yourself or the last admin", async () => {
    const t = await adminToken();
    expect((await api("delete", "/users/asha", t)).status).toBe(400);
    expect((await api("patch", "/users/asha", t).send({ name: "Asha", admin: false })).status).toBe(200);
    expect(users.find("asha")?.admin).toBe(true);
  });
});

describe("dashboard stats", () => {
  it("counts logins, scans, failed scans and drafts per user, and forgets removed users", async () => {
    const { token } = (await login()).body;
    await request().post("/scan").set(bearer(token)).attach("image", await png(), "a.png");
    await request().post("/scan").set(bearer(token)).attach("image", await png(), "b.png");
    extractImpl = async () => {
      throw new ExtractionError("The AI couldn't read this card. Try a clearer photo.", 422);
    };
    await request().post("/scan").set(bearer(token)).attach("image", await png(), "c.png");
    await request().post("/draft").set(bearer(token)).send({ channel: "whatsapp", contact: { name: "Amit" } });

    await users.setPassword("boss", { password: "boss-pass-123", create: true, admin: true });
    const admin = (await login("boss", "boss-pass-123")).body.token;
    expect((await request().get("/admin/api/stats").set(bearer(token))).status).toBe(403);
    const r = await request().get("/admin/api/stats").set(bearer(admin));
    expect(r.status).toBe(200);
    expect(r.body.totals).toMatchObject({ appUsers: 1, activeUsers: 1, scans: 2, scanErrors: 1, drafts: 1 });
    expect(r.body.totals.busiestDay.scans).toBe(2);
    expect(r.body.days).toHaveLength(14); // default: last 14 days
    expect(r.body.days.at(-1)).toMatchObject({ scans: 2, scanErrors: 1, drafts: 1, active: 1 });
    const asha = r.body.users.find((u: { username: string }) => u.username === "asha");
    expect(asha).toMatchObject({ scansInRange: 2, scansTotal: 2 });

    // A custom range: older days count only when they're in it.
    const day = (n: number) => dayKey(new Date(Date.now() - n * 86400_000));
    (deps.stats as StatsStore).record("asha", "scan", new Date(Date.now() - 20 * 86400_000));
    const old = (await request().get(`/admin/api/stats?from=${day(25)}&to=${day(15)}`).set(bearer(admin))).body;
    expect(old.range).toMatchObject({ from: day(25), to: day(15), days: 11 });
    expect(old.totals.scans).toBe(1);
    expect(old.users[0].scansInRange).toBe(1);
    // Future dates, reversed ranges and ranges beyond the 120 days kept are clamped.
    const clamped = (await request().get(`/admin/api/stats?from=2000-01-01&to=2999-01-01`).set(bearer(admin))).body;
    expect(clamped.range).toMatchObject({ to: day(0), days: 120 });
    const reversed = (await request().get(`/admin/api/stats?from=${day(1)}&to=${day(5)}`).set(bearer(admin))).body;
    expect(reversed.range.days).toBe(1);
    expect(asha.lastScan).toBeTruthy();
    expect(r.body.users.map((u: { username: string }) => u.username)).not.toContain("boss"); // admins aren't app users
    expect(JSON.stringify(r.body)).not.toContain("Acme"); // counts only, never card contents

    await users.setPassword("ravi", { create: true });
    (deps.stats as StatsStore).record("ravi", "scan");
    await request().delete("/admin/api/users/ravi").set(bearer(admin));
    expect(deps.stats.snapshot().users.ravi).toBeUndefined();
  });
});
