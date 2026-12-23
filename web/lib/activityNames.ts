/**
 * User activity: the names of what users do (actions) and where they are (screens), with the words the admin panel
 * shows for them, and the steps of the journey (signed up → … → bought a plan) used to find where each user stopped.
 * Shared by the server and the admin panel.
 */

/** Groups, for the timeline's icons and colours. */
export type ActivityGroup = "account" | "scan" | "contacts" | "followup" | "email" | "nitya" | "plan" | "screen" | "crash" | "support";

/** The kinds of activity, for the timeline's filter (in this order). */
export const GROUPS: { key: ActivityGroup; label: string }[] = [
  { key: "screen", label: "Screens" },
  { key: "account", label: "Account" },
  { key: "scan", label: "Scans" },
  { key: "contacts", label: "Contacts" },
  { key: "followup", label: "Follow-ups" },
  { key: "email", label: "Email" },
  { key: "nitya", label: "Ask Nitya" },
  { key: "plan", label: "Plans" },
  { key: "crash", label: "Crashes" },
  { key: "support", label: "Support notes" },
];

/** Every action, with its label and group. Screens are separate (any name the app sends, see screenLabel). */
export const ACTIONS: Record<string, { label: string; group: ActivityGroup }> = {
  signed_up: { label: "Signed up", group: "account" },
  logged_in: { label: "Logged in", group: "account" },
  logged_out: { label: "Logged out", group: "account" },
  app_opened: { label: "Opened the app", group: "account" },
  profile_updated: { label: "Updated profile", group: "account" },
  account_deleted: { label: "Deleted their account", group: "account" },
  scan: { label: "Scanned a card", group: "scan" },
  scan_failed: { label: "Scan failed", group: "scan" },
  card_saved: { label: "Saved a card", group: "contacts" },
  card_edited: { label: "Edited a contact", group: "contacts" },
  card_deleted: { label: "Deleted a contact", group: "contacts" },
  searched: { label: "Searched contacts", group: "contacts" },
  event_created: { label: "Created an event", group: "contacts" },
  event_selected: { label: "Chose an event", group: "contacts" },
  saved_to_phone: { label: "Saved a contact to the phone", group: "contacts" },
  cards_exported: { label: "Exported cards to a file", group: "contacts" },
  reminder_set: { label: "Set a reminder", group: "contacts" },
  google_connected: { label: "Connected Google Drive", group: "contacts" },
  google_disconnected: { label: "Disconnected Google", group: "contacts" },
  message_drafted: { label: "Drafted a follow-up with AI", group: "followup" },
  whatsapp_opened: { label: "Opened WhatsApp to follow up", group: "followup" },
  called: { label: "Called a contact", group: "followup" },
  followup_scheduled: { label: "Scheduled a follow-up", group: "followup" },
  network_on: { label: "Turned on My network", group: "followup" },
  network_off: { label: "Turned off My network", group: "followup" },
  email_template_created: { label: "Created an email template", group: "email" },
  email_template_edited: { label: "Edited an email template", group: "email" },
  email_template_deleted: { label: "Deleted an email template", group: "email" },
  gmail_connected: { label: "Connected Gmail", group: "email" },
  gmail_disconnected: { label: "Disconnected Gmail", group: "email" },
  email_sent: { label: "Sent an email", group: "email" },
  asked_nitya: { label: "Asked Nitya", group: "nitya" },
  researched: { label: "Researched a contact with Nitya", group: "nitya" },
  out_of_scans: { label: "Tried to scan with no scans left", group: "plan" },
  checkout_started: { label: "Started buying a plan", group: "plan" },
  payment_failed: { label: "Payment didn't go through", group: "plan" },
  plan_bought: { label: "Bought a plan", group: "plan" },
  app_crashed: { label: "App crashed", group: "crash" },
  support_note: { label: "Support note", group: "support" },
};

/** Actions the app may report itself (things the server doesn't see); the rest are recorded by the server. */
export const CLIENT_ACTIONS = [
  "app_opened",
  "logged_out",
  "google_connected",
  "google_disconnected",
  "whatsapp_opened",
  "called",
  "followup_scheduled",
  "saved_to_phone",
  "cards_exported",
  "reminder_set",
  "network_on",
  "app_crashed",
] as const;

/** Screen names: what the app sends (snake_case) → what the panel shows. Unknown ones are shown tidied up. */
const SCREENS: Record<string, string> = {
  home: "Home",
  contacts: "Contacts",
  follow_ups: "Follow-ups",
  profile: "Profile",
  chat: "Scan chat",
  scan: "Camera (scanning)",
  card_scanned: "Scanned card review",
  contact: "Contact details",
  plans: "Plans",
  purchase_history: "Purchase history",
  my_card: "My card",
  network: "My network",
  email_templates: "Email templates",
  email_report: "Email report",
  email_details: "Email details",
  follow_up: "Write a follow-up",
  nitya: "Ask Nitya",
  settings: "Server settings",
  delete_account: "Delete account",
  duplicate_compare: "Duplicate check",
};

export function screenLabel(name: string | null | undefined): string {
  if (!name) return "";
  if (name.startsWith("panel_")) return `Web panel: ${name.slice(6).replace(/_/g, " ") || "dashboard"}`;
  return SCREENS[name] ?? name.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function activityLabel(kind: string, name: string): string {
  if (kind === "screen") return `Opened ${screenLabel(name)}`;
  return ACTIONS[name]?.label ?? name.replace(/_/g, " ");
}

export const groupOf = (kind: string, name: string): ActivityGroup => (kind === "screen" ? "screen" : (ACTIONS[name]?.group ?? "account"));

/** The journey, in order. A user's furthest step is the last one they've done; the next is what to help them with. */
export const STEPS = [
  { key: "signed_up", label: "Signed up" },
  { key: "first_scan", label: "Scanned a card" },
  { key: "saved_card", label: "Saved a contact" },
  { key: "google_sheet", label: "Connected Google Sheet" },
  { key: "followed_up", label: "Followed up" },
  { key: "bought_plan", label: "Bought a plan" },
] as const;
export type StepKey = (typeof STEPS)[number]["key"];

/** How long since a user was last active. */
export const INACTIVITY = [
  { key: "today", label: "Active today", min: 0, max: 0 },
  { key: "week", label: "1–7 days", min: 1, max: 7 },
  { key: "month", label: "8–30 days", min: 8, max: 30 },
  { key: "gone", label: "30+ days", min: 31, max: Infinity },
] as const;
export type InactivityKey = (typeof INACTIVITY)[number]["key"];

/** A user in the activity report. */
export type ActivityUser = {
  username: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  created: string;
  /** Removed by an admin, or deleted by the user. */
  removed: "admin" | "self" | null;
  signupMethod: "google" | "password";
  /** When each step was first done (null: not yet). */
  steps: Record<StepKey, string | null>;
  furthest: StepKey;
  /** The first step not done yet, or null when all are. */
  next: StepKey | null;
  scans: number;
  contacts: number;
  plan: "free" | "active" | "expired" | "none" | "unlimited";
  planName: string | null;
  lastActive: string | null;
  daysInactive: number | null;
  /** The last thing they did (not support notes). */
  last: { kind: string; name: string; screen: string | null; channel: string; at: string } | null;
  /** The last screen they opened. */
  lastScreen: string | null;
  /** Channels they've used: app, web. */
  channels: string[];
  appVersion: string | null;
  /** How many times the app crashed on their phone. */
  crashes: number;
  lastNote: { at: string; by: string; note: string; outcome: string | null } | null;
};

/** One row of a user's timeline. */
export type ActivityEvent = {
  id: string;
  at: string;
  kind: "screen" | "action" | "note";
  name: string;
  screen: string | null;
  channel: string;
  appVersion: string | null;
  detail: Record<string, unknown> | null;
};
