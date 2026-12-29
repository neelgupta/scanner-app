import type { Answer, FormField } from "@/lib/events";
import { clientIp, deps, limits, route } from "@/lib/http";
import { MAX_ANSWER, formPage, messagePage } from "@/lib/visitorPage";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" },
  });

const closed = () => html(messagePage("Form not found", "This link is no longer open. Ask for a new QR code."), 404);

async function open(ctx: Ctx) {
  const { id } = await ctx.params;
  const form = id.length <= 40 ? await deps.events.form(id) : undefined;
  if (!form) return undefined;
  const owner = (await deps.users.find(form.username))?.name ?? "the organiser";
  return { id, owner, ...form };
}

function problem(f: FormField, v: string): string | null {
  if (!v) return f.required ? `Fill in "${f.label}".` : null;
  if (v.length > MAX_ANSWER[f.type]) return `"${f.label}" is too long.`;
  if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return `Enter a valid email in "${f.label}".`;
  if (f.type === "phone" && !/^\+?[\d\s()-]{7,}$/.test(v)) return `Enter a valid number in "${f.label}".`;
  if (f.type === "number" && !/^-?[\d\s.,]+$/.test(v)) return `Enter a number in "${f.label}".`;
  return null;
}

/** The visitor form behind an event's QR code. Public: no login. */
export const GET = route(async (_req: Request, ctx: Ctx) => {
  const form = await open(ctx);
  return form ? html(formPage(form.name, form.owner, form.fields)) : closed();
});

export const POST = route(async (req: Request, ctx: Ctx) => {
  const form = await open(ctx);
  if (!form) return closed();
  const thanks = () => html(messagePage("Thank you", `Your details were sent to ${form.owner}.`));
  if (!limits.visitor(clientIp(req)))
    return html(messagePage("Please wait", "Too many forms sent from this network. Try again in an hour."), 429);
  if (Number(req.headers.get("content-length") ?? 0) > 100 * 1024)
    return html(messagePage("Too long", "Shorten your answers and try again."), 413);
  const data = await req.formData().catch(() => null);
  if (!data) return closed();
  if (data.get("company_site")) return thanks(); // a hidden box only bots fill in
  const values = form.fields.map((_, i) => String(data.get(`f${i}`) ?? "").trim());
  const error = form.fields.map((f, i) => problem(f, values[i])).find(Boolean);
  if (error) return html(formPage(form.name, form.owner, form.fields, values, error), 400);
  const answers: Answer[] = form.fields.map((f, i) => ({ label: f.label, type: f.type, value: values[i] })).filter((a) => a.value);
  if (!answers.length) return html(formPage(form.name, form.owner, form.fields, values, "Fill in at least one answer."), 400);
  if (!(await deps.events.addResponse(form.userId, form.id, answers)))
    return html(messagePage("Form full", "This form can't take more answers."), 409);
  return thanks();
});
