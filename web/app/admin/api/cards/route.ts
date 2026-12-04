import { deps, json, requireAdmin, route } from "@/lib/http";

export const dynamic = "force-dynamic";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ["saved", "scanned", "removed"] as const;

/**
 * All users' cards: every scan the server stored, and what the app saved. ?q= search, ?user=, ?from=&to= (the card's
 * Date), ?kind=saved|scanned|removed, ?drive=synced|not_synced, ?page= (100 per page), ?all=1 for CSV (up to 5000).
 */
export const GET = route(async (req) => {
  await requireAdmin(req);
  const p = new URL(req.url).searchParams;
  const all = p.get("all") === "1";
  const page = Math.max(Number(p.get("page")) || 1, 1);
  const size = all ? 5000 : 100;
  const kind = KINDS.find((k) => k === p.get("kind"));
  const drive = p.get("drive") === "synced" || p.get("drive") === "not_synced" ? (p.get("drive") as "synced" | "not_synced") : undefined;
  const [result, summary, users] = await Promise.all([
    deps.cards.search({
      q: p.get("q") ?? undefined,
      user: p.get("user") || undefined,
      from: DATE.test(p.get("from") ?? "") ? p.get("from")! : undefined,
      to: DATE.test(p.get("to") ?? "") ? p.get("to")! : undefined,
      kind,
      drive,
      limit: size,
      offset: all ? 0 : (page - 1) * size,
    }),
    deps.cards.summary(),
    deps.users.list(),
  ]);
  return json({
    ...result,
    page: all ? 1 : page,
    pageSize: size,
    summary,
    users: users.filter((u) => !u.admin).map((u) => ({ username: u.username, name: u.name ?? null })),
  });
});
