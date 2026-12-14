/**
 * Reads a business's own website for Ask Nitya: the home page plus its services / products, about and contact
 * pages, as plain text. Web search often skips the site itself, and it's where the full list of what they offer,
 * their hours and their offices are. The address comes from a scanned card, so only public addresses are fetched
 * (never this computer or the local network), redirects included.
 */
import { lookup } from "node:dns/promises";
import net from "node:net";

/** Domain-parking services a lapsed domain redirects to. */
export const PARKING_HOSTS =
  /(^|\.)(sedoparking\.com|parkingcrew\.net|bodis\.com|dan\.com|afternic\.com|hugedomains\.com|sedo\.com|godaddy\.com|parklogic\.com|above\.com)$/i;
/** A domain-parking page, or one that redirects to one. */
export const PARKED_PAGE =
  /location\.href\s*=\s*["']\/lander|domain (name )?(is|may be) for sale|this domain is parked|buy this domain|domain has expired/i;

const PAGE_TIMEOUT_MS = 6_000;
const MAX_HTML = 1_500_000;
const HOME_CHARS = 3_500;
const PAGE_CHARS = 3_500;
/** The other pages worth reading, best first. */
const PAGE_KINDS = [/solution|service|product|offering|what-we-do/i, /about/i, /contact|reach|location/i];

const PRIVATE = new net.BlockList();
for (const [ip, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
] as const)
  PRIVATE.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
] as const)
  PRIVATE.addSubnet(ip, bits, "ipv6");

function isPrivate(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped) return PRIVATE.check(mapped, "ipv4");
  return PRIVATE.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
}

/** Only http(s) on the default ports, to a host whose every address is public. */
async function isPublicUrl(url: URL): Promise<boolean> {
  if (!/^https?:$/.test(url.protocol) || url.port || url.username) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return !isPrivate(host);
  if (!host.includes(".") || /\.(local|internal|localhost)$/i.test(host)) return false;
  try {
    const addresses = await lookup(host, { all: true });
    return addresses.length > 0 && addresses.every((a) => !isPrivate(a.address));
  } catch {
    return false;
  }
}

/** The page's HTML and where it ended up, following at most 4 redirects, each checked; null if it can't be read. */
async function fetchPage(start: URL): Promise<{ url: URL; html: string } | null> {
  let url = start;
  for (let hop = 0; hop < 5; hop++) {
    if (!(await isPublicUrl(url))) return null;
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
        headers: { "User-Agent": "Mozilla/5.0 (compatible; NoKard)", Accept: "text/html" },
      });
    } catch {
      return null;
    }
    const next = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
    if (next) {
      url = new URL(next, url);
      continue;
    }
    if (!res.ok || !/text\/html|application\/xhtml/i.test(res.headers.get("content-type") ?? "text/html")) return null;
    const html = (await res.text()).slice(0, MAX_HTML);
    if (PARKING_HOSTS.test(url.hostname) || PARKED_PAGE.test(html.slice(0, 20_000))) return null;
    return { url, html };
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘" };

/** Readable text of a page: no scripts, styles or menus' markup; one line per block. */
function pageText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/header|\/footer)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ *\n[\n ]*/g, "\n")
    .trim();
}

/** Links on the same site that look like services / about / contact pages, best first (at most 3, one per kind). */
function pagesWorthReading(html: string, base: URL): URL[] {
  const site = base.hostname.replace(/^www\./, "");
  const links: URL[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const u = new URL(m[1], base);
      if (u.hostname.replace(/^www\./, "") !== site || !/^https?:$/.test(u.protocol)) continue;
      if (/\.(pdf|jpe?g|png|gif|webp|zip|docx?|xlsx?)$/i.test(u.pathname)) continue;
      u.hash = "";
      (u as URL & { label?: string }).label = `${u.pathname} ${pageText(m[2])}`;
      links.push(u);
    } catch {
      // not a usable link
    }
  }
  const chosen: URL[] = [];
  for (const kind of PAGE_KINDS) {
    const hit = links.find(
      (u) => kind.test((u as URL & { label?: string }).label ?? "") && !chosen.some((c) => c.href === u.href) && u.pathname !== base.pathname,
    );
    if (hit) chosen.push(hit);
  }
  return chosen;
}

/** The website's text (home page first, then the pages worth reading), or null when it can't be read. Never throws. */
export async function readBusinessSite(website: string | null | undefined): Promise<{ url: string; text: string } | null> {
  try {
    return await readSite(website);
  } catch (e) {
    console.warn(`Ask Nitya: couldn't read the website ${website}: ${(e as Error).message}`);
    return null;
  }
}

async function readSite(website: string | null | undefined): Promise<{ url: string; text: string } | null> {
  const raw = website?.trim().split(/[\s,;]+/)[0];
  if (!raw) return null;
  let start: URL;
  try {
    start = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const home = (await fetchPage(start)) ?? (start.protocol === "https:" ? await fetchPage(new URL(start.href.replace(/^https:/, "http:"))) : null);
  if (!home) return null;
  const others = await Promise.all(pagesWorthReading(home.html, home.url).map((u) => fetchPage(u)));
  const parts = [`[${home.url.pathname}]\n${pageText(home.html).slice(0, HOME_CHARS)}`];
  for (const page of others) if (page) parts.push(`[${page.url.pathname}]\n${pageText(page.html).slice(0, PAGE_CHARS)}`);
  const text = parts.join("\n\n").trim();
  return text.length > 80 ? { url: home.url.origin, text } : null;
}
