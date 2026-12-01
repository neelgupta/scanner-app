/** Smoke test against the real API: npm run extract -- path/to/card.jpg */
import fs from "node:fs/promises";
import { extractCard } from "../lib/extract";
import { normalizeImage } from "../lib/imaging";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run extract -- path/to/card.jpg");
  process.exit(1);
}
try {
  const fields = await extractCard(await normalizeImage(await fs.readFile(file)));
  console.log(JSON.stringify(fields, null, 2));
} catch (e) {
  console.error(`✗ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
