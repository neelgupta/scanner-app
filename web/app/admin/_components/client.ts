"use client";

/** Shared by the admin pages: the API helper, the login token (this browser tab only) and the signed-in admin. */
import { createContext, useContext } from "react";
import { type Action, type ModuleKey, type Permissions, can as allows } from "@/lib/permissions";

export type PlanStatus = {
  state: "free" | "active" | "none";
  reason?: "free_used" | "expired";
  canScan: boolean;
  /** On a plan and past its fair-use (soft) scan limit. They can still scan. */
  limitReached: boolean;
  /** An unlimited account: no plans, no limits, and nothing about payments in the app. */
  unlimited?: boolean;
  scansLeft: number | null;
  scansUsed: number;
  scanLimit: number | null;
  planName: string | null;
  expiresAt: string | null;
  freeScans: number;
};
export type User = {
  username: string;
  name?: string;
  email?: string;
  phone?: string;
  /** Signed link to the profile photo, or null without one. */
  photoUrl?: string | null;
  /** Set when the user was removed (soft delete: their data is kept and they can be restored). */
  removedAt?: string | null;
  /** They deleted their own account from the app: their data is erased and it can't be restored. */
  deletedByUser?: boolean;
  created: string;
  admin: boolean;
  /** The web panel role an admin picked; null: the default role. */
  roleId?: string | null;
  lastSeen?: string | null;
  /** Scans in all, and in the last 30 days. */
  scans?: number;
  scans30?: number;
  plan?: PlanStatus | null;
};
/** Prices are in paise. */
export type AdminPlan = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  gstPercent: number;
  gst: number;
  total: number;
  durationDays: number;
  scanLimit: number | null;
  features: string[];
  active: boolean;
  created: string;
  subscribers: number;
};
export type Payment = {
  id: string;
  username: string;
  planId: string;
  planName: string;
  amount: number;
  gst: number;
  total: number;
  status: "created" | "paid" | "expired" | "failed";
  providerPaymentId?: string;
  created: string;
  paidAt?: string;
  /** GST invoice number (paid payments). */
  invoiceNo?: string;
  /** Signed link to the invoice PDF; null until the invoice details are set up. */
  invoiceUrl?: string | null;
};
/** The seller's details printed on GST invoices. */
export type InvoiceSettings = {
  legalName?: string;
  address?: string;
  gstin?: string;
  sac?: string;
  email?: string;
  phone?: string;
  prefix: string;
  ready: boolean;
  state: { code: string; name: string } | null;
};

/** Paise → "₹3,999" or "₹4,718.82". */
export function rupees(paise: number): string {
  const r = paise / 100;
  return `₹${r.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
/** admin: everything. Everyone else: what their role allows (permissions, from /me). */
export type Me = {
  username: string;
  name: string | null;
  admin: boolean;
  role: { id: string; name: string } | null;
  permissions: Permissions;
};

/** Whether the signed-in person's role allows this action on this page. */
export const can = (me: Me, module: ModuleKey, action: Action = "view") => me.admin || allows(me.permissions, module, action);
/** Whether they see everyone's data on this page (else only their own). */
export const seesAll = (me: Me, module: "dashboard" | "cards" | "ai" | "reports" | "email") => me.admin || me.permissions[module]?.scope === "all";

const TOKEN_KEY = "nocard.admin.token";

export function readToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function saveToken(t: string | null) {
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

export class Expired extends Error {}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  // X-Client: web, so User activity shows this came from the web panel (not the app).
  const headers: Record<string, string> = { "Content-Type": "application/json", "X-Client": "web" };
  const t = readToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data: { detail?: string } & Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {}
  if (res.status === 401 && path !== "/login" && path !== "/auth/google") throw new Expired("Your login has expired. Please log in again.");
  if (!res.ok) throw new Error(data.detail || `Something went wrong (${res.status}).`);
  return data as T;
}


/** An image the admin API serves (needs the login, so <img src> can't load it directly): a blob: URL, or null. */
export async function adminImage(path: string): Promise<string | null> {
  const t = readToken();
  const res = await fetch(path, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
  if (res.status === 401) throw new Expired("Your login has expired. Please log in again.");
  if (!res.ok) return null;
  return URL.createObjectURL(await res.blob());
}

export const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
};

/** "3 min ago", "Yesterday", "12 Nov" … */
export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return "Never";
  const t = new Date(iso).getTime();
  if (isNaN(t)) return "Never";
  const mins = Math.round((now - t) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return fmtDate(iso);
}

type AdminContext = { me: Me; onExpired: (message: string) => void };
export const AdminCtx = createContext<AdminContext | null>(null);

/** The signed-in admin, and what to call when the login has expired. */
export function useAdmin(): AdminContext {
  const ctx = useContext(AdminCtx);
  if (!ctx) throw new Error("useAdmin must be used inside the admin layout");
  return ctx;
}
