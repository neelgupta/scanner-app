import { z } from "zod";
import { RecordIn, validCardId } from "@/lib/cards";
import { HttpError, deps, json, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const PatchIn = z.object({
  /** Columns to change (merged in). */
  record: RecordIn.optional(),
  drive: z.enum(["synced", "not_synced"]).optional(),
});

async function cardId(ctx: Ctx) {
  const { id } = await ctx.params;
  if (!validCardId(id)) throw new HttpError(404, "This card was not found.");
  return id;
}

/** Changes a card's details (Status, Tags, notes…) and/or marks it synced to the user's Google Sheet. */
export const PATCH = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  const id = await cardId(ctx);
  const parsed = PatchIn.safeParse(await readJson(req, 200 * 1024));
  if (!parsed.success) throw new HttpError(400, "The card changes are not valid.");
  const card = await deps.cards.update(user.id, id, parsed.data);
  if (!card) throw new HttpError(404, "This card was not found.");
  return json({ card });
});

/** Deleted in the app: hidden from the user, kept in the database. */
export const DELETE = route(async (req, ctx: Ctx) => {
  const user = await requireUser(req);
  const id = await cardId(ctx);
  await deps.cards.remove(user.id, id);
  return json({ ok: true });
});
