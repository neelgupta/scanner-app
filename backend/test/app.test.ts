import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { encodeCard } from "../src/card.ts";
import type { Draft, DraftIn } from "../src/draft.ts";
import { ExtractionError } from "../src/extract.ts";
import { CardDataInput, type CardData } from "../src/schema.ts";
import { createSession, readSession } from "../src/session.ts";
import { generatePassword, UserStore } from "../src/users.ts";

const SECRET = "test-session-secret";
const CARD = CardDataInput.parse({ name: "Asha Patel", business: "Acme Pvt Ltd", phones: ["+919876543210"] });

let dir: string;
let users: UserStore;
let extractImpl: (jpeg: Buffer, back?: Buffer) => Promise<CardData>;
let draftImpl: (input: DraftIn) => Promise<Draft>;
let app: ReturnType<typeof createApp>;
let password: string;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "cards-"));
  users = new UserStore(path.join(dir, "users.json"));
  password = await users.setPassword("asha", { name: "Asha Patel", create: true });
  extractImpl = async () => CARD;
  draftImpl = async (input) => ({ subject: null, message: `Hi ${input.contact.name}` });
  app = createApp({
    users,
    sessionSecret: SECRET,
    extract: (j, b) => extractImpl(j, b),
    draft: (i) => draftImpl(i),
    scansPerHour: 3,
  });
});

const png = () => sharp({ create: { width: 2400, height: 1400, channels: 3, background: "white" } }).png().toBuffer();
const login = (u = "asha", p = password) => request(app).post("/login").send({ username: u, password: p });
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
    expect(r.body.user).toEqual({ username: "asha", name: "Asha Patel" });
    expect(readSession(r.body.token, SECRET)).toBe("asha");
    const me = await request(app).get("/me").set(bearer(r.body.token));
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
    expect((await request(app).get("/me").set(bearer(token))).status).toBe(401);
  });

  it("requires a valid session for everything except /health, /login and /app.apk", async () => {
    expect((await request(app).get("/health")).status).toBe(200);
    expect((await request(app).get("/me")).status).toBe(401);
    expect((await request(app).post("/scan")).status).toBe(401);
    expect((await request(app).get("/me").set(bearer("garbage.token"))).status).toBe(401);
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
    const r = await request(app).post("/scan").set(bearer(token)).attach("image", await png(), "card.png");
    expect(r.status).toBe(200);
    expect(r.body.fields.name).toBe("Asha Patel");
    expect(size).toBe(1600);
  });

  it("rejects a non-image and passes through AI errors", async () => {
    const { token } = (await login()).body;
    const bad = await request(app).post("/scan").set(bearer(token)).attach("image", Buffer.from("nope"), "x.jpg");
    expect(bad.status).toBe(400);
    extractImpl = async () => {
      throw new ExtractionError("The AI service is very busy right now. Try again in a minute.", 503);
    };
    const busy = await request(app).post("/scan").set(bearer(token)).attach("image", await png(), "card.png");
    expect(busy.status).toBe(503);
  });

  it("passes the back side too when sent", async () => {
    const { token } = (await login()).body;
    let gotBack = false;
    extractImpl = async (_front, back) => {
      gotBack = !!back && (await sharp(back).metadata()).format === "jpeg";
      return CARD;
    };
    const r = await request(app)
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
      statuses.push((await request(app).post("/scan").set(bearer(token)).attach("image", await png(), "c.png")).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
  });
});

describe("POST /draft", () => {
  it("needs a login, validates input and returns the draft", async () => {
    expect((await request(app).post("/draft").send({})).status).toBe(401);
    const { token } = (await login()).body;
    expect((await request(app).post("/draft").set(bearer(token)).send({ channel: "fax" })).status).toBe(400);
    let got: DraftIn | undefined;
    draftImpl = async (input) => {
      got = input;
      return { subject: null, message: "Hi Amit, great meeting you." };
    };
    const r = await request(app)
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
    const page = await request(app).get(`/card?d=${d}`);
    expect(page.status).toBe(200);
    expect(page.text).toContain("Rahul &lt;b&gt;Verma&lt;/b&gt;");
    expect(page.text).not.toContain("<b>Verma");
    expect(page.text).toContain("https://wa.me/919876543210");
    const vcf = await request(app).get(`/card.vcf?d=${d}`);
    expect(vcf.status).toBe(200);
    expect(vcf.headers["content-type"]).toContain("text/vcard");
    expect(vcf.text).toContain("ORG:Acme\\, Inc");
    expect(vcf.text).toContain("TEL;TYPE=CELL:+91 98765 43210");
    expect((await request(app).get("/card?d=garbage")).status).toBe(404);
  });
});
