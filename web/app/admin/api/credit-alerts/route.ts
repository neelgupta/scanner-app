import { z } from "zod";
import { CREDIT_PROVIDERS, CreditAlertError, DEFAULT_LIMIT_USD } from "@/lib/creditAlerts";
import { HttpError, deps, json, readJson, requirePerm, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const view = async () => ({ alerts: await deps.creditAlerts.list(), defaultLimitUsd: DEFAULT_LIMIT_USD });
const guard = <T,>(fn: () => Promise<T>) =>
  fn().catch((e) => {
    throw e instanceof CreditAlertError ? new HttpError(e.status, e.message) : e;
  });

/** Settings → Low-credit alerts: each provider's credit, estimated balance and who is told. */
export const GET = route(async (req) => {
  await requirePerm(req, "settings", "view");
  return json(await view());
});

const SaveIn = z.object({
  provider: z.enum(CREDIT_PROVIDERS),
  /** The balance the account has right now; leave out to keep counting from the last one. */
  creditUsd: z.number().optional(),
  limitUsd: z.number(),
  email: z.string().max(200),
  whatsapp: z.string().max(30),
});

export const PUT = route(async (req) => {
  const { me } = await requirePerm(req, "settings", "edit");
  const p = SaveIn.safeParse(await readJson(req));
  if (!p.success) throw new HttpError(400, "Check the amounts and the contact details.");
  await guard(() => deps.creditAlerts.save(p.data.provider, p.data));
  console.log(`admin ${me.username} updated the low-credit alert for ${p.data.provider}`);
  return json(await view());
});

const ProviderIn = z.object({ provider: z.enum(CREDIT_PROVIDERS) });

/** Sends the alert now, to check the email and WhatsApp reach the person. */
export const POST = route(async (req) => {
  await requirePerm(req, "settings", "edit");
  const p = ProviderIn.safeParse(await readJson(req));
  if (!p.success) throw new HttpError(400, "Choose a provider.");
  return json({ results: await guard(() => deps.creditAlerts.test(p.data.provider)) });
});

export const DELETE = route(async (req) => {
  await requirePerm(req, "settings", "edit");
  const p = ProviderIn.safeParse(await readJson(req));
  if (!p.success) throw new HttpError(400, "Choose a provider.");
  await deps.creditAlerts.remove(p.data.provider);
  return json(await view());
});
