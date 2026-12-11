"use client";

/** Shared by the admin pages: the API helper, the login token (this browser tab only) and the signed-in admin. */
import { createContext, useContext } from "react";
import type { Permission } from "@/lib/permissions";

export type PlanStatus = {
  state: "free" | "active" | "none";
  reason?: "free_used" | "expired";
  canScan: boolean;
  /** On a plan and past its fair-use (soft) scan limit. They can still scan. */
  limitReached: boolean;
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
  created: string;
  admin: boolean;
  /** Their role (Roles page): what they may do in this panel. None: an app user only. */
  role: { id: string; name: string } | null;
  /** Their role's permissions ([] without one). */
  permissions: Permission[];
  lastSeen?: string | null;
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
/** Who is signed in: admins have every permission; anyone else what their role allows (see lib/permissions.ts). */
export type Me = { username: string; name: string | null; admin: boolean; role: string | null; permissions: Permission[] };

/** A role from the Roles page. */
export type AdminRole = {
  id: string;
  name: string;
  description: string | null;
  permissions: Permission[];
  members: number;
  createdBy: string | null;
  created: string;
  updated: string;
};

const TOKEN_KEY = "nocard.admin.token";

/**
 * Whose login api() sends: the admin panel's, or the user portal's while the portal shows the shared pages
 * (Dashboard, Cards) for the signed-in user. Each frame sets it before showing a page.
 */
let activeKey = TOKEN_KEY;
export function setLoginFrom(frame: "admin" | "portal") {
  activeKey = frame === "portal" ? PORTAL_TOKEN_KEY : TOKEN_KEY;
}

export function readToken(): string | null {
  try {
    return sessionStorage.getItem(activeKey);
  } catch {
    return null;
  }
}
/**
 * One login for the whole website: the admin panel and the user portal keep their logins apart (each its own key, this
 * tab only), but moving from one to the other keeps you logged in: with none of its own, a page takes the other's.
 */
export function adoptLogin(otherKey: string): boolean {
  try {
    if (sessionStorage.getItem(TOKEN_KEY)) return false;
    const other = sessionStorage.getItem(otherKey);
    if (!other) return false;
    sessionStorage.setItem(TOKEN_KEY, other);
    return true;
  } catch {
    return false;
  }
}

export const PORTAL_TOKEN_KEY = "nokard.portal.token";

export function saveToken(t: string | null) {
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

export class Expired extends Error {}

/** In the user portal the shared pages are about the signed-in account, admins included (?mine=1). */
function scoped(path: string): string {
  if (activeKey !== PORTAL_TOKEN_KEY || !path.startsWith("/admin/api/")) return path;
  return `${path}${path.includes("?") ? "&" : "?"}mine=1`;
}

export async function api<T>(method: string, rawPath: string, body?: unknown): Promise<T> {
  const path = scoped(rawPath);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const t = readToken();
  if (t) headers.Authorization = `Bearer ${t}`;
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data: { detail?: string } & Record<string, unknown> = {};
  try {
    data = await res.json();
  } catch {}
  if (res.status === 401 && path !== "/login") throw new Expired("Your login has expired. Please log in again.");
  if (!res.ok) throw new Error(data.detail || `Something went wrong (${res.status}).`);
  return data as T;
}


/** An image the admin API serves (needs the login, so <img src> can't load it directly): a blob: URL, or null. */
export async function adminImage(path: string): Promise<string | null> {
  const t = readToken();
  const res = await fetch(scoped(path), { headers: t ? { Authorization: `Bearer ${t}` } : {} });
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

/** base: where the shared pages' links point ("/admin", or "/portal" when the portal shows them). */
type AdminContext = { me: Me; onExpired: (message: string) => void; base?: "/admin" | "/portal" };
export const AdminCtx = createContext<AdminContext | null>(null);

/** The signed-in admin, and what to call when the login has expired. */
export function useAdmin(): AdminContext {
  const ctx = useContext(AdminCtx);
  if (!ctx) throw new Error("useAdmin must be used inside the admin layout");
  return ctx;
}
