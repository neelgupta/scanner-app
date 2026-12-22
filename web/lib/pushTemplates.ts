/**
 * Custom notifications from the admin panel: templates (a title and a text with {{variables}}) the admin saves once,
 * then sends to one or many users from the Users page, each user getting their own details filled in. A tap on the
 * notification opens the app (the app handles that for every push, see mobile/lib/push.dart).
 */
import { z } from "zod";
import type { Db } from "./db";
import { iso } from "./db";
import type { MailTriggers } from "./mailTriggers";
import type { PushStore } from "./push";
import type { UserStore } from "./users";

/** What a notification may use; filled from each user's own details (the same values as the emails). */
export const PUSH_VARIABLES = [
  { token: "name", label: "Full name", sample: "Asha Verma" },
  { token: "first_name", label: "First name", sample: "Asha" },
  { token: "username", label: "Username", sample: "asha" },
  { token: "plan_name", label: "Plan name", sample: "Pro yearly" },
  { token: "plan_expires", label: "Plan end date", sample: "10 Dec 2027" },
  { token: "scans_left", label: "Scans left", sample: "120" },
  { token: "app_name", label: "App name", sample: "NoKard" },
] as const;
const KNOWN = new Set<string>(PUSH_VARIABLES.map((v) => v.token));
export const SAMPLE: Record<string, string> = Object.fromEntries(PUSH_VARIABLES.map((v) => [v.token, v.sample]));

export const TemplateIn = z.object({
  name: z.string().trim().min(1, "Give the template a name.").max(80),
  title: z.string().trim().min(1, "Enter the notification's title.").max(65),
  body: z.string().trim().min(1, "Enter the notification's text.").max(240),
});

export class PushTemplateError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Replaces {{token}} with the value; an empty value leaves a gap, tidied up. */
export function fill(text: string, values: Partial<Record<string, string>>): string {
  return text
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, t: string) => values[t] ?? "")
    .replace(/\s+([,.!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** The {{tokens}} in a text that aren't known (refused when saving). */
const unknownTokens = (text: string) => [...text.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map((m) => m[1]).filter((t) => !KNOWN.has(t));

export type PushTemplate = { id: string; name: string; title: string; body: string; createdBy: string | null; created: string; updated: string };

const toTemplate = (r: Record<string, any>): PushTemplate => ({
  id: r.id,
  name: r.name,
  title: r.title,
  body: r.body,
  createdBy: r.created_by ?? null,
  created: iso(r.created),
  updated: iso(r.updated),
});

export class PushTemplateStore {
  constructor(
    private readonly db: Db,
    private readonly push: PushStore,
    private readonly users: UserStore,
    private readonly triggers: MailTriggers,
  ) {}

  async list(): Promise<PushTemplate[]> {
    return (await this.db.query("select * from push_templates order by lower(name)")).map(toTemplate);
  }

  private check(input: unknown) {
    const p = TemplateIn.safeParse(input);
    if (!p.success) throw new PushTemplateError(400, p.error.issues[0]?.message ?? "Check the template.");
    const bad = [...new Set([...unknownTokens(p.data.title), ...unknownTokens(p.data.body)])];
    if (bad.length) throw new PushTemplateError(400, `Unknown variable${bad.length > 1 ? "s" : ""}: ${bad.map((b) => `{{${b}}}`).join(", ")}.`);
    return p.data;
  }

  async create(input: unknown, by: string): Promise<PushTemplate> {
    const t = this.check(input);
    const [r] = await this.db.query("insert into push_templates (name, title, body, created_by) values ($1, $2, $3, $4) returning *", [t.name, t.title, t.body, by]);
    return toTemplate(r);
  }

  async update(id: string, input: unknown): Promise<PushTemplate | undefined> {
    const t = this.check(input);
    const [r] = await this.db.query("update push_templates set name = $2, title = $3, body = $4, updated = now() where id = $1 returning *", [id, t.name, t.title, t.body]);
    return r && toTemplate(r);
  }

  async remove(id: string): Promise<boolean> {
    return (await this.db.query("delete from push_templates where id = $1 returning id", [id])).length > 0;
  }

  async get(id: string): Promise<PushTemplate | undefined> {
    const [r] = await this.db.query("select * from push_templates where id = $1", [id]);
    return r && toTemplate(r);
  }

  /**
   * Sends a title and text to these users, each with their own details filled in. Returns how many phones got it, and
   * who didn't (no phone registered for notifications, unknown username).
   */
  async send(usernames: string[], title: string, body: string): Promise<{ sent: number; reached: number; skipped: { username: string; reason: string }[] }> {
    if (!this.push.enabled) throw new PushTemplateError(503, "Notifications aren't set up on the server (FCM_SERVICE_ACCOUNT).");
    const check = this.check({ name: "x", title, body });
    const skipped: { username: string; reason: string }[] = [];
    let sent = 0;
    let reached = 0;
    for (const username of [...new Set(usernames)].slice(0, 5000)) {
      const u = await this.users.find(username);
      if (!u) {
        skipped.push({ username, reason: "Not found" });
        continue;
      }
      const v = await this.triggers.values(u);
      const n = await this.push.sendTo([u.id], { title: fill(check.title, v), body: fill(check.body, v), data: { type: "admin_message" } });
      sent += n;
      if (n) reached++;
      else skipped.push({ username, reason: "No phone registered for notifications" });
    }
    return { sent, reached, skipped };
  }
}
