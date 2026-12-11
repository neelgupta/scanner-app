"use client";

/**
 * The user portal (/portal): any app user signs in here to manage their email on the web. It calls the same API as
 * the app (/email/…), so templates, the sending account, sent emails and clicks are the same on the phone and here.
 * Its login is kept apart from the admin panel's (its own token, this browser tab only).
 */
import { createContext, useContext } from "react";

export type PortalMe = { username: string; name: string | null; email: string | null; admin: boolean; permissions: string[] };

export type TemplateButton = { label: string; url: string };
export type Attachment = { id: string; filename: string; mime: string; size: number };
export type Template = {
  id: string;
  title: string;
  subject: string;
  body: string;
  active: boolean;
  event: string | null;
  mode: "auto" | "scheduled" | "manual";
  sendTime: string | null;
  tz: string;
  buttons: TemplateButton[];
  attachments: Attachment[];
  created: string;
  updated: string;
};
export type SendingAccount = {
  kind: "gmail" | "smtp";
  email: string;
  fromName: string | null;
  connectedAt: string;
  smtp: { host: string; port: number; user: string | null } | null;
};
export type EmailSetup = {
  templates: Template[];
  account: SendingAccount | null;
  gmailAvailable: boolean;
  waitingForGmail: number;
  limits: { templates: number; attachments: number; attachmentBytes: number; buttons: number };
  variables: string[];
};
export type OutboxItem = {
  id: string;
  templateId: string | null;
  templateTitle: string | null;
  cardId: string;
  toEmail: string;
  toName: string | null;
  subject: string;
  body: string;
  sendAt: string;
  status: "waiting_gmail" | "pending" | "sending" | "sent" | "failed" | "cancelled";
  error: string | null;
  sentAt: string | null;
  created: string;
  fromEmail: string | null;
  attachments: string[];
  buttons: { label: string; url: string; link: string; clicks: number }[];
};
export type ClickReport = {
  templateId: string;
  title: string;
  sent: number;
  clickedBy: number;
  buttons: { label: string; url: string; clicks: number; people: number }[];
  people: { cardId: string; name: string | null; email: string; clicks: number; last: string; buttons: { label: string; clicks: number; last: string }[] }[];
};
export type OverallReport = {
  sent: number;
  sentWithButtons: number;
  clicks: number;
  clickedBy: number;
  days: { day: string; sent: number; clicks: number }[];
  topButtons: { label: string; template: string | null; clicks: number; people: number }[];
  events: { event: string | null; sent: number; sentWithButtons: number; clicks: number; clickedBy: number }[];
  recent: { cardId: string; name: string | null; email: string; label: string; template: string | null; at: string }[];
};

const TOKEN_KEY = "nokard.portal.token";

export function readToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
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

export const ADMIN_TOKEN_KEY = "nocard.admin.token";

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

type PortalContext = { me: PortalMe; onExpired: (message: string) => void };
export const PortalCtx = createContext<PortalContext | null>(null);

export function usePortal(): PortalContext {
  const ctx = useContext(PortalCtx);
  if (!ctx) throw new Error("usePortal must be used inside the portal layout");
  return ctx;
}

/** Runs an API call; an expired login goes back to the login screen, other errors are passed to `fail`. */
export function useAct(fail: (message: string | null) => void) {
  const { onExpired } = usePortal();
  return async (fn: () => Promise<void>) => {
    fail(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof Expired) onExpired(e.message);
      else fail((e as Error).message);
    }
  };
}

/** The user's time zone, for scheduled templates and the clicks report (today's name: some browsers say Asia/Calcutta). */
export const localTz = () => {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  return tz === "Asia/Calcutta" ? "Asia/Kolkata" : tz;
};
