import { z } from "zod";
import { HttpError, readJson, route } from "@/lib/http";
import { secondStep } from "@/lib/panelLogin";

export const dynamic = "force-dynamic";

const CodeIn = z.object({ ticket: z.string().min(10).max(1000), code: z.string().trim().min(6).max(30) });

/** Step two, for admins and staff: the code from the authenticator app (or a backup code). */
export const POST = route(async (req) => {
  const parsed = CodeIn.safeParse(await readJson(req));
  if (!parsed.success) throw new HttpError(400, "Enter the 6-digit code.");
  return secondStep(req, parsed.data.ticket, parsed.data.code);
});
