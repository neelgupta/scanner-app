import { ExtractionError } from "@/lib/extractCommon";
import { HttpError, deps, json, requirePerm, route, syncApiKeys } from "@/lib/http";
import { orgUsage } from "@/lib/openaiOrg";
import { usageFilter } from "../filter";

export const dynamic = "force-dynamic";

/** OpenAI's real numbers for the same dates as the AI usage page (needs an Admin key), next to what this app logged. */
export const GET = route(async (req) => {
  const { only } = await requirePerm(req, "ai");
  if (only) throw new HttpError(403, "Only people who see everyone's AI usage can compare with OpenAI.");
  await syncApiKeys();
  const { from, to } = usageFilter(new URL(req.url).searchParams);
  try {
    const [openai, ours] = await Promise.all([orgUsage(from, to), deps.aiUsage.report({ from, to, provider: "openai" })]);
    return json({ from, to, openai, app: ours.totals });
  } catch (e) {
    if (e instanceof ExtractionError) throw new HttpError(e.status, e.message);
    throw e;
  }
});
