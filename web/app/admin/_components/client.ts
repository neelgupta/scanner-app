"use client";

/** Shared by the admin pages: the API helper, the login token (this browser tab only) and the signed-in admin. */
import { createContext, useContext } from "react";

export type User = { username: string; name?: string; created: string; admin: boolean; lastSeen?: string | null };
export type Me = { username: string; name: string | null; admin: boolean };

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
