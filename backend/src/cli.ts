/** Smoke test against the real API: npm run extract -- path/to/card.jpg */
import fs from "node:fs/promises";
import { extractCard } from "./extract.ts";
import { normalizeImage } from "./imaging.ts";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run extract -- path/to/card.jpg");
  process.exit(1);
}
const fields = await extractCard(await normalizeImage(await fs.readFile(file)));
console.log(JSON.stringify(fields, null, 2));
