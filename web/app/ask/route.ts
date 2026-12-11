import { withAiContext } from "@/lib/aiUsage";
import { AskIn } from "@/lib/askCard";
import { HttpError, deps, json, limits, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Ask Nitya: a question about one card, answered from the card and the web, and kept in that card's chat. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const parsed = AskIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Type a question about this card (up to 500 characters).");
  if (!limits.ask(user.username)) throw new HttpError(429, "You've asked Nitya a lot this hour. Try again later.");
  const reply = await withAiContext(user, "ask", () => deps.ask(parsed.data));
  const { cardKey, question } = parsed.data;
  if (cardKey) {
    // The answer still reaches the phone if it can't be kept.
    await deps.nityaChats.add(user.id, cardKey, question, reply).catch((e) => console.error(`Ask Nitya: couldn't keep the chat: ${(e as Error).message}`));
  }
  return json(reply);
});

function cardKey(req: Request): string {
  const key = new URL(req.url).searchParams.get("card")?.trim() ?? "";
  if (!key || key.length > 300) throw new HttpError(400, "Which card?");
  return key;
}

/** The chat about one card (?card=<key>), oldest first. */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ messages: await deps.nityaChats.list(user.id, cardKey(req)) });
});

/** Clears the chat about one card (?card=<key>). */
export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  await deps.nityaChats.clear(user.id, cardKey(req));
  return json({ ok: true });
});
