import type { LogFilter } from "./mailSend";

/** The Email logs filters from the address: ?status=&category=&q=&from=&to=&limit=&offset= (dates as YYYY-MM-DD). */
export function logFilter(url: string): LogFilter {
  const q = new URL(url).searchParams;
  const day = (v: string | null, add = 0) => {
    if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
    const d = new Date(`${v}T00:00:00+05:30`);
    return isNaN(d.getTime()) ? undefined : new Date(d.getTime() + add * 86400_000).toISOString();
  };
  const status = q.get("status");
  return {
    status: status === "sent" || status === "failed" ? status : undefined,
    eventType: q.get("category") || undefined,
    q: q.get("q")?.slice(0, 200) || undefined,
    from: day(q.get("from")),
    to: day(q.get("to"), 1),
    limit: Number(q.get("limit")) || 50,
    offset: Number(q.get("offset")) || 0,
  };
}
