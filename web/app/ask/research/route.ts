import { withAiContext } from "@/lib/aiUsage";
import { ResearchIn, type Research } from "@/lib/askCard";
import { ExtractionError } from "@/lib/extractCommon";
import { HttpError, deps, json, limits, readJson, requireUser, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** What Nitya found about a card before (?card=<key>), or { research: null } if she hasn't looked yet. */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const key = new URL(req.url).searchParams.get("card")?.trim() ?? "";
  if (!key || key.length > 300) throw new HttpError(400, "Which card?");
  return json({ research: await deps.nityaResearch.get(user.id, key) });
});

/**
 * Ask Nitya: researches the card on the web (the business and the person) and keeps the result.
 * With "Accept: application/x-ndjson" the answer streams, one JSON object per line: {"part":"person","reply":{…}}
 * and {"part":"business","reply":{…}} as each is ready, then {"done":true,"research":{…}}, or {"error":"…"}.
 * {"ping":true} lines keep the connection open while it works. Otherwise one JSON answer at the end: { research }.
 */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  const parsed = ResearchIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Which card?");
  if (!limits.ask(user.username)) throw new HttpError(429, "You've asked Nitya a lot this hour. Try again later.");
  const { card, cardKey } = parsed.data;
  // "Research again": the last report is kept and added to, so it doesn't change at random from run to run.
  const previous = await deps.nityaResearch.get(user.id, cardKey).catch(() => null);
  const keep = (research: Research) =>
    // The result still reaches the phone if it can't be kept.
    deps.nityaResearch
      .put(user.id, cardKey, research)
      .catch((e) => console.error(`Ask Nitya: couldn't keep the research: ${(e as Error).message}`));

  if (!(req.headers.get("accept") ?? "").includes("application/x-ndjson")) {
    const research = await withAiContext(user, "ask", () => deps.research(card, undefined, previous));
    await keep(research);
    return json({ research });
  }

  const encoder = new TextEncoder();
  let open = true;
  let ping: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (o: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(o)}\n`));
        } catch {
          open = false; // the phone went away: the research still finishes and is kept
        }
      };
      ping = setInterval(() => send({ ping: true }), 10_000);
      withAiContext(user, "ask", () => deps.research(card, (part, reply) => send({ part, reply }), previous))
        .then(async (research) => {
          await keep(research);
          send({ done: true, research });
        })
        .catch((e) => {
          const known = e instanceof HttpError || e instanceof ExtractionError;
          if (!known) console.error(e);
          send({ error: known ? (e as Error).message : "Something went wrong on the server." });
        })
        .finally(() => {
          clearInterval(ping);
          if (open) {
            open = false;
            controller.close();
          }
        });
    },
    cancel() {
      open = false;
      clearInterval(ping);
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      // nginx and similar proxies: pass each line on at once instead of holding the answer back.
      "X-Accel-Buffering": "no",
    },
  });
});
