import { z } from "zod";
import { cardReader, config } from "@/lib/config";
import { HttpError, deps, json, readJson, requirePerm, route, syncApiKeys } from "@/lib/http";
import { SECRET_NAMES } from "@/lib/secrets";

export const dynamic = "force-dynamic";

/** Settings → API keys: which keys are set (secrets only as ••••1234) and which AI reads cards. */
export const GET = route(async (req) => {
  await requirePerm(req, "settings", "view");
  return json({ ...(await deps.secrets.view()), reader: cardReader(), googleDefaultClientId: config.googleClientIds[0] ?? null });
});

const value = z.string().trim().max(2000).nullable();
const KeysIn = z
  .object(Object.fromEntries(SECRET_NAMES.map((n) => [n, value.optional()])) as Record<(typeof SECRET_NAMES)[number], z.ZodOptional<typeof value>>)
  .strict();

/** Saves keys: a string sets one, null clears it, a key not sent stays as it is. In use within seconds. */
export const PUT = route(async (req) => {
  const { me } = await requirePerm(req, "settings", "edit");
  const parsed = KeysIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Invalid keys.");
  const k = parsed.data;
  if (k.razorpayKeyId && !/^rzp_(test|live)_[A-Za-z0-9]{6,}$/.test(k.razorpayKeyId))
    throw new HttpError(400, "The Razorpay key ID looks like rzp_test_… or rzp_live_….");
  if (k.openaiModel && !/^[\w.:-]{2,100}$/.test(k.openaiModel))
    throw new HttpError(400, "The OpenAI model is a name like gpt-4.1-mini (letters, numbers, dots and dashes).");
  if (k.azureEndpoint && !/^https:\/\/[^\s/]+/i.test(k.azureEndpoint))
    throw new HttpError(400, "The Azure endpoint is an https:// address, like https://your-resource.cognitiveservices.azure.com/.");
  if (k.whatsappPhoneId && !/^\d{5,20}$/.test(k.whatsappPhoneId))
    throw new HttpError(400, "The WhatsApp phone number ID is a number (Meta → WhatsApp → API setup), not the phone number itself.");
  if (k.whatsappTemplate && !/^[a-z0-9_]{1,512}$/.test(k.whatsappTemplate))
    throw new HttpError(400, "The WhatsApp template name uses lowercase letters, numbers and underscores.");
  await deps.secrets.update(k, me.username);
  await syncApiKeys(true);
  const names = Object.keys(k).join(", ");
  console.log(`admin ${me.username} updated API keys: ${names}`);
  return json({ ...(await deps.secrets.view()), reader: cardReader(), googleDefaultClientId: config.googleClientIds[0] ?? null });
});
