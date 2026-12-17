import { deps, requirePerm, route } from "@/lib/http";
import { logFilter } from "@/lib/mailLogQuery";
import { categoryLabel } from "@/lib/mailShared";

export const dynamic = "force-dynamic";

/** One CSV cell; values starting with = + - @ get an apostrophe so spreadsheets never run them. */
function cell(v: unknown): string {
  if (v == null) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The logs matching the filters as a CSV file (opens in Excel or Google Sheets). */
export const GET = route(async (req) => {
  const { only } = await requirePerm(req, "email", "view");
  const logs = await deps.mail.allLogs({ ...logFilter(req.url), username: only?.username, limit: undefined, offset: undefined });
  const rows = [
    ["Time (UTC)", "Status", "Category", "To", "Subject", "From mailbox", "From address", "User", "Error", "Message ID", "Sent by", "Resent"],
    ...logs.map((l) => [
      l.sentAt.replace("T", " ").slice(0, 19),
      l.status,
      categoryLabel(l.eventType),
      l.to,
      l.subject,
      l.mailAccountLabel,
      l.mailAccountFromEmail,
      l.username,
      l.error,
      l.messageId,
      l.sentBy,
      l.resentAt ? "yes" : "",
    ]),
  ];
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="email-logs-${new Date().toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
});
