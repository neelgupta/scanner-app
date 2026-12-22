import { z } from "zod";
import { HttpError, deps, json, publicOrigin, readJson, requirePerm, route } from "@/lib/http";
import { LEGAL_PAGES, legalFill } from "@/lib/legal";

export const dynamic = "force-dynamic";

/** Legal pages: both pages as written, and their public addresses. */
export const GET = route(async (req) => {
  await requirePerm(req, "legal", "view");
  const [pages, fill] = await Promise.all([deps.legal.all(), legalFill(deps.billing)]);
  const origin = publicOrigin(req);
  // What {{company}} / {{contact}} will show, and whether the contact details are missing.
  const details = { company: fill.legalName?.trim() || null, hasContact: !!(fill.email?.trim() || fill.phone?.trim()), freeScans: fill.freeScans };
  return json({ pages: LEGAL_PAGES.map((p) => ({ key: p.key, url: `${origin}${p.path}`, ...pages[p.key] })), details });
});

const LegalIn = z.object({ key: z.enum(["terms", "privacy"]), html: z.string().max(500_000) });

/** Saves one page. It's live at /terms or /privacy straight away. */
export const PUT = route(async (req) => {
  const { me } = await requirePerm(req, "legal", "edit");
  const parsed = LegalIn.safeParse(await readJson(req, 600 * 1024));
  if (!parsed.success) throw new HttpError(400, "The page is too long, or the request is invalid.");
  const page = await deps.legal.save(parsed.data.key, parsed.data.html, me.username);
  console.log(`${me.username} updated the ${page.title} page`);
  return json({ page: { key: parsed.data.key, ...page } });
});
