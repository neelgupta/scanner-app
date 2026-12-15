"use client";

/** Page numbers under a paged list (AI usage calls, Email logs): ‹ 1 … 4 5 [6] 7 8 … 12 ›. */

/** Page numbers for 1..count: the first, the last and two either side of the current one, with "…" between. */
function pageList(page: number, count: number): (number | "…")[] {
  const out: (number | "…")[] = [];
  for (let i = 1; i <= count; i++) {
    if (i === 1 || i === count || Math.abs(i - page) <= 2) out.push(i);
    else if (out[out.length - 1] !== "…") out.push("…");
  }
  return out;
}

/** page counts from 1. */
export function Pages({ page, count, onPage }: { page: number; count: number; onPage: (page: number) => void }) {
  return (
    <nav className="pages" aria-label="Pages">
      <button onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Previous page">
        ‹
      </button>
      {pageList(page, count).map((pg, i) =>
        pg === "…" ? (
          <span key={`gap${i}`} className="pages-gap">
            …
          </span>
        ) : (
          <button key={pg} className={pg === page ? "on" : undefined} onClick={() => onPage(pg)} aria-current={pg === page ? "page" : undefined}>
            {pg}
          </button>
        ),
      )}
      <button onClick={() => onPage(page + 1)} disabled={page >= count} aria-label="Next page">
        ›
      </button>
    </nav>
  );
}
