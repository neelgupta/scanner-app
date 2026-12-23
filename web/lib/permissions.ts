/**
 * What a web panel role can be given (shared by the server and the panel's pages): per page View / Create / Edit /
 * Delete, and for the pages that show users' data whether it's the person's own or everyone's. See lib/roles.ts.
 */
export type Action = "view" | "create" | "edit" | "delete";
export type Scope = "own" | "all";

/** The pages a role can be given, the actions each one has, and whether it shows users' data (own or all). */
export const MODULES = [
  { key: "dashboard", label: "Dashboard", actions: ["view"], scoped: true },
  { key: "cards", label: "Cards", actions: ["view"], scoped: true },
  { key: "ai", label: "AI usage", actions: ["view"], scoped: true },
  { key: "users", label: "Users", actions: ["view", "create", "edit", "delete"], scoped: false },
  { key: "roles", label: "Roles", actions: ["view", "create", "edit", "delete"], scoped: false },
  { key: "reports", label: "Reports", actions: ["view"], scoped: true },
  // Create: add support notes (who called the user and what they said).
  { key: "activity", label: "User activity", actions: ["view", "create"], scoped: false },
  { key: "network", label: "Live map", actions: ["view"], scoped: false },
  // Email with own data: only the Logs page, with the emails sent to them (Edit: resend a failed one; Delete: cancel a
  // scheduled one). Templates, Mail accounts and Routing are shared settings: they need All users.
  { key: "email", label: "Email", actions: ["view", "create", "edit", "delete"], scoped: true },
  { key: "plans", label: "Plans", actions: ["view", "create", "edit", "delete"], scoped: false },
  { key: "settings", label: "Settings", actions: ["view", "edit"], scoped: false },
  { key: "legal", label: "Legal pages (Terms & Privacy)", actions: ["view", "edit"], scoped: false },
  { key: "shareApp", label: "Share the app (in the mobile app)", actions: ["view"], scoped: false },
] as const satisfies readonly { key: string; label: string; actions: readonly Action[]; scoped: boolean }[];

export type ModuleKey = (typeof MODULES)[number]["key"];
export type Permission = { view?: boolean; create?: boolean; edit?: boolean; delete?: boolean; scope?: Scope };
export type Permissions = Partial<Record<ModuleKey, Permission>>;


/** What an admin can do: everything, everyone's data. */
export const FULL_ACCESS: Permissions = Object.fromEntries(
  MODULES.map((m) => [m.key, { ...Object.fromEntries(m.actions.map((a) => [a, true])), ...(m.scoped ? { scope: "all" } : {}) }]),
) as Permissions;

/**
 * How a role's permissions are stored (roles.permissions): a list like ["cards.view", "cards.all", "users.create"],
 * where "<page>.all" means everyone's data on that page (else only the person's own). The same list format as the
 * roles-and-user-portal branch, which shares this table; names neither knows are skipped.
 */
export function toList(p: Permissions): string[] {
  return MODULES.flatMap((m) => {
    const perm = p[m.key];
    if (!perm?.view) return [];
    return [...(m.actions as readonly Action[]).filter((a) => perm[a]).map((a) => `${m.key}.${a}`), ...(m.scoped && perm.scope === "all" ? [`${m.key}.all`] : [])];
  });
}

/** A stored list (see toList) as permissions. */
function fromList(list: unknown[]): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const item of list) {
    if (typeof item !== "string") continue;
    const [mod, what] = item.split(".");
    if (!mod || !what) continue;
    out[mod] ??= {};
    if (what === "all") out[mod].scope = "all";
    else out[mod][what] = true;
  }
  return out;
}

/**
 * Keeps only real pages and actions; any of Create / Edit / Delete also gives View (they're on that page); scope only
 * on the data pages, "own" unless "all". Takes the object form (from the Roles page) or the stored list.
 */
export function cleanPermissions(input: unknown): Permissions {
  const out: Permissions = {};
  const src = (Array.isArray(input) ? fromList(input) : input && typeof input === "object" ? input : {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
  for (const m of MODULES) {
    const p = src[m.key];
    if (!p || typeof p !== "object") continue;
    const perm: Permission = {};
    for (const a of m.actions as readonly Action[]) if (p[a] === true) perm[a] = true;
    if (perm.create || perm.edit || perm.delete) perm.view = true;
    if (!perm.view) continue;
    if (m.scoped) perm.scope = p.scope === "all" ? "all" : "own";
    out[m.key] = perm;
  }
  return out;
}

/**
 * Whether the panel login asks for the authenticator code (FULL_ACCESS, so every admin, included): anyone whose role
 * reaches other people's data or shared settings. A role that sees only the person's own doesn't need it.
 */
export function needsTwoStep(perms: Permissions): boolean {
  return MODULES.some((m) => m.key !== "shareApp" && !!perms[m.key]?.view && (!m.scoped || perms[m.key]?.scope === "all"));
}

export function can(perms: Permissions, module: ModuleKey, action: Action = "view"): boolean {
  return !!perms[module]?.[action];
}
