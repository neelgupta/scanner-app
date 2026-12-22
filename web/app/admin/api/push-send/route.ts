import { z } from "zod";
import { PushTemplateError } from "@/lib/pushTemplates";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const SendIn = z.object({
  usernames: z.array(z.string().min(1).max(100)).min(1, "Choose at least one user.").max(5000),
  /** A saved template, or a one-off title and text. */
  templateId: z.string().uuid().optional(),
  title: z.string().max(65).optional(),
  body: z.string().max(240).optional(),
});

/** Sends a notification to the chosen users, each with their own details filled in. */
export const POST = route(async (req) => {
  const { me } = await requirePerm(req, "users", "edit");
  const p = SendIn.safeParse(await readJson(req));
  if (!p.success) throw new HttpError(400, p.error.issues[0]?.message ?? "Check what you're sending.");
  try {
    let { title, body } = p.data;
    if (p.data.templateId) {
      const t = await deps.pushTemplates.get(p.data.templateId);
      if (!t) throw new HttpError(404, "No such template.");
      ({ title, body } = t);
    }
    const r = await deps.pushTemplates.send(p.data.usernames, title ?? "", body ?? "");
    console.log(`admin ${me.username} sent a notification to ${p.data.usernames.length} user(s): ${r.reached} reached`);
    return json(r);
  } catch (e) {
    if (e instanceof PushTemplateError) throw new HttpError(e.status, e.message);
    throw e;
  }
});
