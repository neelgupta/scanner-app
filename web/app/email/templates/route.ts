import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, MAX_BUTTONS, MAX_TEMPLATES, VARIABLES } from "@/lib/email";
import { parseTemplate } from "@/lib/emailInput";
import { HttpError, deps, json, readJson, requireUser, route } from "@/lib/http";
import { config } from "@/lib/config";

export const dynamic = "force-dynamic";

/** The user's templates, their Gmail connection and how many emails are waiting for it. */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const [templates, gmail, outbox] = await Promise.all([
    deps.email.templates(user.id),
    deps.email.gmail(user.id),
    deps.email.outbox(user.id, 200),
  ]);
  return json({
    templates,
    gmail,
    gmailAvailable: !!(config.google.webClientId && config.google.clientSecret),
    waitingForGmail: outbox.filter((o) => o.status === "waiting_gmail").length,
    limits: { templates: MAX_TEMPLATES, attachments: MAX_ATTACHMENTS, attachmentBytes: MAX_ATTACHMENT_BYTES, buttons: MAX_BUTTONS },
    variables: VARIABLES,
  });
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  const t = parseTemplate(await readJson(req, 64 * 1024));
  if ((await deps.email.templates(user.id)).length >= MAX_TEMPLATES)
    throw new HttpError(400, `You can have up to ${MAX_TEMPLATES} templates. Delete one to add another.`);
  return json({ template: await deps.email.createTemplate(user.id, t) }, 201);
});
