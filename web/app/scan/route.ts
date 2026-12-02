import { withAiContext } from "@/lib/aiUsage";
import { chargeScan } from "@/lib/checkout";
import { HttpError, deps, json, limits, requireUser, route } from "@/lib/http";
import { InvalidImageError, normalizeImage } from "@/lib/imaging";

const MAX_BYTES = 15 * 1024 * 1024;

async function normalize(file: File): Promise<Buffer> {
  if (file.size > MAX_BYTES) throw new HttpError(413, "Image is larger than 15 MB.");
  try {
    return await normalizeImage(Buffer.from(await file.arrayBuffer()));
  } catch (e) {
    if (e instanceof InvalidImageError) throw new HttpError(400, e.message);
    throw e;
  }
}

/** Photo in (form field "image", plus optionally "back"), extracted fields out. Nothing is stored. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  if (Number(req.headers.get("content-length") ?? 0) > 2 * MAX_BYTES + 1024 * 1024)
    throw new HttpError(413, "Image is larger than 15 MB.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "Send the photo in a form field named 'image'.");
  }
  const front = form.get("image");
  const back = form.get("back");
  if (!(front instanceof File)) throw new HttpError(400, "Send the photo in a form field named 'image'.");
  // Free scans / plan: checked (and one taken) before the AI runs; given back if the card can't be read.
  const charged = user.admin ? null : await chargeScan(user.username);
  let fields;
  try {
    if (!limits.scan(user.username)) throw new HttpError(429, "Scan limit reached for this hour. Try again later.");
    const [jpeg, backJpeg] = await Promise.all([normalize(front), back instanceof File ? normalize(back) : undefined]);
    try {
      fields = await withAiContext(user.username, "scan", () => deps.extract(jpeg, backJpeg));
    } catch (e) {
      await deps.stats.record(user.username, "scanError");
      throw e;
    }
    console.log(`scan by ${user.username}${backJpeg ? " (front + back)" : ""}`);
  } catch (e) {
    if (charged) await deps.billing.refundScan(user.username, charged);
    throw e;
  }
  await deps.stats.record(user.username, "scan");
  return json({ fields, ...(user.admin ? {} : { plan: await deps.billing.status(user.username) }) });
});
