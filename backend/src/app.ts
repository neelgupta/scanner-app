import fs from "node:fs/promises";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { z } from "zod";
import { config } from "./config.ts";
import { cardPage, decodeCard, toVCard } from "./card.ts";
import { DraftIn, draftFollowUp } from "./draft.ts";
import { ExtractionError, extractCard } from "./extract.ts";
import { InvalidImageError, normalizeImage } from "./imaging.ts";
import { createSession, readSession } from "./session.ts";
import { UserStore } from "./users.ts";

/**
 * The server only reads cards: login, then photo in → extracted fields out.
 * Each user's sheet and photos are written by the app straight into *their own* Google Drive.
 */
export type Deps = {
  users: UserStore;
  sessionSecret: string;
  extract: typeof extractCard;
  draft?: typeof draftFollowUp;
  scansPerHour?: number;
  apkPath?: string;
};

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const LoginIn = z.object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) });

/** Simple per-key sliding-window limiter (one server instance is enough for this app). */
function rateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) {
      hits.set(key, recent);
      return false;
    }
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

type Authed = Request & { username?: string };

export function createApp(deps: Deps) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));
  const allowScan = rateLimiter(deps.scansPerHour ?? 60, 60 * 60 * 1000);
  const allowLoginTry = rateLimiter(10, 15 * 60 * 1000); // per username: slows password guessing
  const allowDraft = rateLimiter(120, 60 * 60 * 1000);

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Public: lets a phone install the app from a link.
  app.get("/app.apk", async (_req, res) => {
    const apk = deps.apkPath;
    const exists = apk && (await fs.access(apk).then(() => true, () => false));
    if (!exists) throw new HttpError(404, "The app hasn't been built yet.");
    res.type("application/vnd.android.package-archive").download(apk, "card-scanner.apk");
  });

  // Public "My card" page and contact file. The details are in the link itself; nothing is stored.
  app.get("/card", (req, res) => {
    const card = decodeCard(req.query.d);
    if (!card) throw new HttpError(404, "This card link is incomplete or broken.");
    res.set("Cache-Control", "public, max-age=300").type("html").send(cardPage(card, String(req.query.d)));
  });
  app.get("/card.vcf", (req, res) => {
    const card = decodeCard(req.query.d);
    if (!card) throw new HttpError(404, "This card link is incomplete or broken.");
    const file = card.n.replace(/[^A-Za-z0-9 ._-]/g, "").trim() || "contact";
    res.attachment(`${file}.vcf`).set("Content-Type", "text/vcard; charset=utf-8").send(toVCard(card));
  });

  app.post("/login", async (req, res) => {
    if (!deps.sessionSecret) throw new HttpError(500, "SESSION_SECRET is not set on the server.");
    const { username, password } = LoginIn.parse(req.body);
    const key = username.trim().toLowerCase();
    if (!allowLoginTry(key)) throw new HttpError(429, "Too many login attempts. Wait 15 minutes and try again.");
    const user = await deps.users.verify(username, password);
    if (!user) throw new HttpError(401, "Wrong username or password.");
    res.json({ token: createSession(user.username, deps.sessionSecret), user: { username: user.username, name: user.name ?? null } });
  });

  // Everything below needs a logged-in user.
  app.use((req: Authed, _res, next) => {
    const token = (req.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const username = token && deps.sessionSecret ? readSession(token, deps.sessionSecret) : null;
    if (!username || !deps.users.find(username))
      return next(new HttpError(401, "Your login has expired or the account was removed. Please log in again."));
    req.username = username;
    next();
  });

  app.get("/me", (req: Authed, res) => {
    const user = deps.users.find(req.username!)!;
    res.json({ username: user.username, name: user.name ?? null });
  });

  /** Photo in (plus optionally the card's back side), extracted fields out. Nothing is stored on the server. */
  app.post(
    "/scan",
    upload.fields([
      { name: "image", maxCount: 1 },
      { name: "back", maxCount: 1 },
    ]),
    async (req: Authed, res) => {
      const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
      const front = files.image?.[0];
      if (!front) throw new HttpError(400, "Send the photo in a form field named 'image'.");
      if (!allowScan(req.username!)) throw new HttpError(429, "Scan limit reached for this hour. Try again later.");
      const normalize = async (f: Express.Multer.File) => {
        try {
          return await normalizeImage(f.buffer);
        } catch (e) {
          if (e instanceof InvalidImageError) throw new HttpError(400, e.message);
          throw e;
        }
      };
      const backFile = files.back?.[0];
      const [jpeg, back] = await Promise.all([normalize(front), backFile ? normalize(backFile) : undefined]);
      const fields = await deps.extract(jpeg, back);
      console.log(`scan by ${req.username}${back ? " (front + back)" : ""}`);
      res.json({ fields });
    },
  );

  /** AI-drafted follow-up message for a contact. Nothing is stored on the server. */
  app.post("/draft", async (req: Authed, res) => {
    if (!deps.draft) throw new HttpError(501, "Drafting is not available on this server.");
    const parsed = DraftIn.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "Invalid draft request.");
    if (!allowDraft(req.username!)) throw new HttpError(429, "Draft limit reached for this hour. Try again later.");
    res.json(await deps.draft(parsed.data));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError || err instanceof ExtractionError)
      return void res.status(err.status).json({ detail: err.message });
    if (err instanceof z.ZodError) return void res.status(400).json({ detail: "Enter a username and password." });
    if (err instanceof multer.MulterError) return void res.status(413).json({ detail: "Image is larger than 15 MB." });
    console.error(err);
    res.status(500).json({ detail: "Something went wrong on the server." });
  });

  return app;
}

export function defaultApp() {
  return createApp({
    users: new UserStore(config.usersFile),
    sessionSecret: config.sessionSecret,
    extract: extractCard,
    draft: draftFollowUp,
    scansPerHour: config.scansPerHour,
    apkPath: config.apkPath,
  });
}
