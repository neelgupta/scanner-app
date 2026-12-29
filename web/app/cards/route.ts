import { RecordIn, validCardId } from "@/lib/cards";
import { HttpError, deps, json, publicOrigin, requireUser, route } from "@/lib/http";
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
  // What visitors sent through an event's QR form shows up among the contacts.
  await deps.events.makeContacts(user.id).catch((e) => console.warn(`QR responses as contacts: ${(e as Error).message}`));
  const cards = await deps.cards.list(user.id, {
    drive: drive === "synced" || drive === "not_synced" ? drive : undefined,
  });
  return json({ cards });
});

/**
 * Saves a card: form fields "record" (JSON), "front" and "back" (photos, optional), "scanId" (the cardId /scan gave,
 * to save that stored scan instead of making a new card; its photos are already here). Always kept, Drive or not.
 */
/** Answer when the app saved a scan without photos but the stored scan wasn't found: it sends them again. */
const SEND_PHOTOS = "The scan wasn't found on the server. Send the photos.";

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
  // Saving a card the server stored when it was scanned: that one becomes the saved card (no second copy).
  const scanId = String(form.get("scanId") ?? "");
  // The app leaves the photos out when it has a scanId (the server stored them at scan time). If that scan is gone,
  // it's told to send them (409, SEND_PHOTOS), so a card is never saved without its photo.
  const confirmed = validCardId(scanId) ? await deps.cards.confirm(user.id, scanId, record, front, back) : undefined;
  if (!confirmed && !front) throw new HttpError(409, SEND_PHOTOS);
  const card = confirmed ?? (await deps.cards.create(user.id, record, front, back));
  // The user's email template for this card (its event), sent from their Gmail now or at the template's time.
  let email = null;
  try {
    email = await deps.email.queueForCard(user, card, publicOrigin(req));
  } catch (e) {
    console.warn(`Email template for card ${card.id}: ${(e as Error).message}`);
  }
  return json({ card, email: email && { status: email.status, sendAt: email.sendAt, to: email.toEmail } }, 201);
});
