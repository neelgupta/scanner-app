import sharp from "sharp";
import { deps } from "@/lib/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** The NoKard logo (a copy of brand/nokard-mark.svg, so the standalone build has it too). */
const LOGO_SVG = `<svg width="330" height="330" viewBox="272.688 144 330 330" fill="none" xmlns="http://www.w3.org/2000/svg">
<path d="M554.791 190.958L506.667 238.239V329.564H482.055V233.058L482.379 230.143L483.674 227.229L485.617 224.314L537.562 173.47L554.791 190.958Z" fill="url(#paint0_linear_30_87)"/>
<path d="M396.559 293.941V391.095L396.236 394.01L395.264 396.601L392.673 400.001L342.477 447.93L325.637 430.119L371.947 385.914V293.941H396.559Z" fill="url(#paint1_linear_30_87)"/>
<path d="M547.148 155.982C560.026 155.982 570.465 166.422 570.465 179.299C570.465 187.414 566.32 194.559 560.032 198.736L559.131 448.74H533.223L534.125 198.642C527.915 194.453 523.831 187.353 523.831 179.299C523.831 166.422 534.271 155.982 547.148 155.982Z" fill="url(#paint2_linear_30_87)"/>
<path d="M382.958 268.681C396.909 268.681 408.218 279.99 408.218 293.941C408.218 295.19 408.127 296.418 407.952 297.618L540.631 423.955C542.216 423.643 543.853 423.48 545.529 423.48C559.48 423.48 570.789 434.789 570.789 448.74C570.789 462.691 559.48 474 545.529 474C531.578 474 520.269 462.691 520.269 448.74C520.269 447.491 520.36 446.264 520.535 445.064L387.854 318.726C386.27 319.038 384.633 319.201 382.958 319.201C369.007 319.201 357.698 307.892 357.698 293.941C357.698 279.99 369.007 268.681 382.958 268.681Z" fill="#3459E6"/>
<path d="M329.847 144C343.798 144 355.107 155.309 355.107 169.26C355.107 170.879 354.954 172.463 354.663 173.998L489.26 305.151C490.907 304.808 492.613 304.628 494.361 304.628C508.133 304.628 519.297 315.792 519.297 329.564C519.297 343.336 508.133 354.5 494.361 354.5C480.589 354.5 469.425 343.336 469.425 329.564C469.425 328.04 469.562 326.548 469.824 325.1L342.801 201.327V417.713C349.986 422.089 354.783 429.997 354.783 439.025C354.783 452.796 343.619 463.961 329.847 463.961C316.075 463.961 304.911 452.796 304.911 439.025C304.911 429.997 309.708 422.089 316.893 417.713V190.95C309.522 186.538 304.587 178.475 304.587 169.26C304.587 155.309 315.896 144 329.847 144Z" fill="url(#paint3_linear_30_87)"/>
<circle cx="329.847" cy="169.26" r="12.3062" fill="white"/>
<circle cx="494.361" cy="329.564" r="12.3062" fill="white"/>
<defs>
<linearGradient id="paint0_linear_30_87" x1="518.423" y1="182.214" x2="518.423" y2="313.372" gradientUnits="userSpaceOnUse">
<stop stop-color="#2DCBFB"/>
<stop offset="1" stop-color="#3459E6"/>
</linearGradient>
<linearGradient id="paint1_linear_30_87" x1="361.098" y1="293.941" x2="361.098" y2="439.025" gradientUnits="userSpaceOnUse">
<stop stop-color="#3459E6"/>
<stop offset="0.45" stop-color="#2DCBFB"/>
<stop offset="1" stop-color="white"/>
</linearGradient>
<linearGradient id="paint2_linear_30_87" x1="547.148" y1="156.306" x2="547.148" y2="448.74" gradientUnits="userSpaceOnUse">
<stop stop-color="#2DCBFB"/>
<stop offset="1" stop-color="#3459E6"/>
</linearGradient>
<linearGradient id="paint3_linear_30_87" x1="425" y1="189.5" x2="328.5" y2="464" gradientUnits="userSpaceOnUse">
<stop stop-color="#3459E6"/>
<stop offset="1" stop-color="#2DCBFB"/>
</linearGradient>
</defs>
</svg>`;

/** The logo as a PNG (mail apps don't show SVG), made once per server. */
let brand: Promise<Buffer> | null = null;
const brandPng = () =>
  (brand ??= sharp(Buffer.from(LOGO_SVG), { density: 384 })
    .resize(240, 240, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
    .catch((e) => {
      brand = null;
      throw e;
    }));

/**
 * Pictures in system emails (image blocks): /mail-image/brand is the logo, /mail-image/<id> an uploaded picture.
 * Public, because the people the emails go to open them without a login.
 */
export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const headers = { "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" };
  try {
    if (id === "brand") return new Response(new Uint8Array(await brandPng()), { headers: { ...headers, "Content-Type": "image/png" } });
    const img = await deps.mailTemplates.image(id);
    if (!img) return new Response("Not found", { status: 404 });
    return new Response(new Uint8Array(img.data), { headers: { ...headers, "Content-Type": img.mime } });
  } catch (e) {
    console.warn(`mail image ${id}: ${(e as Error).message}`);
    return new Response("Not found", { status: 404 });
  }
}
