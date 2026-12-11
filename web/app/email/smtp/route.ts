import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import { HttpError, deps, json, limits, readJson, requireUser, route } from "@/lib/http";
import { mailProvider } from "@/lib/mailProvider";

/** The ports mail servers take submissions on; anything else is refused (this connects to a host the user names). */
const PORTS = [25, 465, 587, 2525];

const SmtpIn = z.object({
  fromName: z.string().trim().max(80, "Keep the name under 80 characters.").nullish().transform((v) => v || null),
  fromEmail: z.string().trim().email("Enter the email address to send from.").max(200),
  host: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Enter the SMTP server, e.g. smtp.zoho.in.")
    .max(255)
    .regex(/^[a-z0-9.-]+$/, "Enter the SMTP server's name, e.g. smtp.office365.com."),
  port: z.number().int().refine((p) => PORTS.includes(p), `The port must be one of ${PORTS.join(", ")} (usually 587 or 465).`),
  user: z.string().trim().max(200).nullish().transform((v) => v || null),
  /** Left empty when saving again: the stored password is kept. */
  pass: z.string().max(500).nullish().transform((v) => v || null),
});

/** True for loopback, private, link-local and other addresses that aren't on the public internet. */
function privateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith("::ffff:")) return privateAddress(v.slice(7));
    return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || a >= 224;
}

/** The user's own SMTP account for template emails (replaces Gmail if that was connected). The login is checked first. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  if (!limits.smtp(user.id)) throw new HttpError(429, "Too many tries. Wait an hour and try again.");
  const parsed = SmtpIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Check the email account details.");
  const a = parsed.data;
  // A public mail server only: never something on the server's own network.
  const addresses = await lookup(a.host, { all: true }).catch(() => []);
  if (!addresses.length) throw new HttpError(400, `There's no mail server called ${a.host}. Check the name.`);
  if (addresses.some((x) => privateAddress(x.address))) throw new HttpError(400, "That server isn't on the public internet.");
  const existing = await deps.email.account(user.id);
  const sameLogin = existing?.kind === "smtp" && existing.smtp?.host === a.host && existing.smtp?.user === a.user;
  const pass = a.pass ?? (sameLogin ? await deps.email.smtpPassword(user.id) : null);
  if (a.user && !pass) throw new HttpError(400, "Enter the password (for Gmail, Outlook and Zoho, an app password).");
  try {
    await mailProvider().verify({ kind: "smtp", fromName: a.fromName, fromEmail: a.fromEmail, host: a.host, port: a.port, user: a.user, pass });
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  await deps.email.connectSmtp(user.id, { fromName: a.fromName, fromEmail: a.fromEmail, host: a.host, port: a.port, user: a.user, pass });
  console.log(`${user.username} connected SMTP ${a.fromEmail} (${a.host}:${a.port}) for template emails`);
  return json({ account: await deps.email.account(user.id) });
});
