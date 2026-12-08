import { z } from "zod";
import { HttpError, deps, json, publicOrigin, readJson, requireUser, route } from "@/lib/http";

const SendIn = z.object({ cardId: z.string().uuid(), templateId: z.string().uuid() });

/**
 * "Email" on a card in the chat: sends the chosen template to that person now, from the user's Gmail (or it waits
 * for Gmail to be connected). Any of the user's templates, and again if it was sent before.
 */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const parsed = SendIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Choose a template.");
  const [card, template] = await Promise.all([
    deps.cards.get(user.id, parsed.data.cardId),
    deps.email.template(user.id, parsed.data.templateId),
  ]);
  if (!card) throw new HttpError(404, "This card isn't on the server.");
  if (!template) throw new HttpError(404, "That template was deleted.");
  const email = await deps.email.sendNow(user, card, template, publicOrigin(req));
  if (!email) throw new HttpError(400, "This card has no email address.");
  return json({ email }, 201);
});
