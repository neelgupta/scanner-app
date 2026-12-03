import { RecordIn } from "@/lib/cards";
import { HttpError, deps, json, requireUser, route } from "@/lib/http";
import { InvalidImageError, normalizeImage } from "@/lib/imaging";

export const dynamic = "force-dynamic";

const MAX_BYTES = 15 * 1024 * 1024;

async function photo(v: FormDataEntryValue | null): Promise<Buffer | undefined> {
  if (!(v instanceof File)) return undefined;
  if (v.size > MAX_BYTES) throw new HttpError(413, "Image is larger than 15 MB.");
  try {
    return await normalizeImage(Buffer.from(await v.arrayBuffer()));
  } catch (e) {
    if (e instanceof InvalidImageError) throw new HttpError(400, e.message);
    throw e;
  }
}

/** The user's saved cards, newest first. ?drive=not_synced for the ones still to go to their Google Sheet. */
export const GET = route(async (req) => {
  const user = await requireUser(req);
  const drive = new URL(req.url).searchParams.get("drive");
  const cards = await deps.cards.list(user.id, {
    drive: drive === "synced" || drive === "not_synced" ? drive : undefined,
  });
  return json({ cards });
});

/** Saves a card: form fields "record" (JSON), "front" and "back" (photos, optional). Always kept, Drive or not. */
export const POST = route(async (req) => {
  const user = await requireUser(req);
  if (Number(req.headers.get("content-length") ?? 0) > 2 * MAX_BYTES + 1024 * 1024)
    throw new HttpError(413, "Image is larger than 15 MB.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new HttpError(400, "Send the card as a form with a 'record' field.");
  }
  let record;
  try {
    record = RecordIn.parse(JSON.parse(String(form.get("record") ?? "")));
  } catch {
    throw new HttpError(400, "The card details are missing or not valid.");
  }
  const [front, back] = await Promise.all([photo(form.get("front")), photo(form.get("back"))]);
  const card = await deps.cards.create(user.id, record, front, back);
  return json({ card }, 201);
});
