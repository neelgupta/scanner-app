"use client";

/**
 * AI usage → "Compare with OpenAI": OpenAI's own requests, tokens and spend for the page's dates (needs the Admin key in
 * Settings → API keys), next to what this app logged for OpenAI. The difference is calls this server doesn't make
 * (another app or script using the same key, or another server with its own log).
 */
import { useState } from "react";
import { Expired, api } from "./client";

type Org = {
  from: string;
  to: string;
  openai: {
    requests: number;
    inputTokens: number;
    cachedTokens: number;
    outputTokens: number;
    costUsd: number | null;
    byModel: { model: string; requests: number; inputTokens: number; outputTokens: number }[];
    byKey: { keyId: string; requests: number; inputTokens: number; outputTokens: number }[];
  };
  app: { calls: number; input_tokens: number; output_tokens: number; cost: number };
};

const n = (v: number) => v.toLocaleString("en-IN");
const usd = (v: number) => `$${v.toFixed(2)}`;
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : "—");

export function OpenAiCompare({ from, to, onExpired }: { from: string; to: string; onExpired: (m: string) => void }) {
  const [data, setData] = useState<Org | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setData(await api<Org>("GET", `/admin/api/ai-usage/openai?from=${from}&to=${to}`));
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else setError((e as Error).message);
    }
    setBusy(false);
  };

  const o = data?.openai;
  const a = data?.app;
  return (
    <div className="card">
      <div className="card-head" style={{ padding: 0 }}>
        <div>
          <h2>Compare with OpenAI</h2>
          <p className="muted" style={{ margin: 0 }}>
            OpenAI&apos;s own numbers for these dates (whole organization, UTC days) next to what this app logged. Needs an Admin key in
            Settings → API keys.
          </p>
        </div>
        <button onClick={run} disabled={busy}>
          {busy ? "Reading…" : data ? "Refresh" : "Compare"}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {o && a && (
        <>
          <table className="users" style={{ marginTop: 12 }}>
            <thead>
              <tr>
                <th />
                <th>OpenAI (all keys)</th>
                <th>This app</th>
                <th>This app&apos;s share</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Requests</td>
                <td>{n(o.requests)}</td>
                <td>{n(a.calls)}</td>
                <td>{pct(a.calls, o.requests)}</td>
              </tr>
              <tr>
                <td>Input tokens</td>
                <td>{n(o.inputTokens)}</td>
                <td>{n(a.input_tokens)}</td>
                <td>{pct(a.input_tokens, o.inputTokens)}</td>
              </tr>
              <tr>
                <td>Output tokens</td>
                <td>{n(o.outputTokens)}</td>
                <td>{n(a.output_tokens)}</td>
                <td>{pct(a.output_tokens, o.outputTokens)}</td>
              </tr>
              <tr>
                <td>Spend</td>
                <td>{o.costUsd === null ? "—" : usd(o.costUsd)}</td>
                <td>{usd(a.cost)} (estimate)</td>
                <td>{o.costUsd ? pct(a.cost, o.costUsd) : "—"}</td>
              </tr>
            </tbody>
          </table>
          <p className="muted small">
            The rest is calls this server didn&apos;t make: another app or script using the same key, or another server with its own log.
          </p>
          <h3>By model (OpenAI)</h3>
          <table className="users">
            <thead>
              <tr>
                <th>Model</th>
                <th>Requests</th>
                <th>Input tokens</th>
                <th>Output tokens</th>
              </tr>
            </thead>
            <tbody>
              {o.byModel.slice(0, 15).map((m) => (
                <tr key={m.model}>
                  <td>
                    <code className="inline">{m.model}</code>
                  </td>
                  <td>{n(m.requests)}</td>
                  <td>{n(m.inputTokens)}</td>
                  <td>{n(m.outputTokens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>By API key (OpenAI)</h3>
          <table className="users">
            <thead>
              <tr>
                <th>Key ID</th>
                <th>Requests</th>
                <th>Input tokens</th>
                <th>Output tokens</th>
              </tr>
            </thead>
            <tbody>
              {o.byKey.map((k) => (
                <tr key={k.keyId}>
                  <td>
                    <code className="inline">{k.keyId}</code>
                  </td>
                  <td>{n(k.requests)}</td>
                  <td>{n(k.inputTokens)}</td>
                  <td>{n(k.outputTokens)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
