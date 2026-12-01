import fs from "node:fs";
import { Readable } from "node:stream";
import { HttpError, deps, route } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Public: lets a phone install the app from a link. */
export const GET = route(async () => {
  const apk = deps.apkPath;
  const stat = apk ? await fs.promises.stat(apk).catch(() => null) : null;
  if (!apk || !stat?.isFile()) throw new HttpError(404, "The app hasn't been built yet.");
  const body = Readable.toWeb(fs.createReadStream(apk)) as ReadableStream;
  return new Response(body, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": 'attachment; filename="card-scanner.apk"',
      "Content-Length": String(stat.size),
    },
  });
});
