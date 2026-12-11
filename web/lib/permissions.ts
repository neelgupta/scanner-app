/**
 * Role-based access to the admin panel. Every page and admin API route needs one of these permissions; a role is a
 * named set of them (Roles page), and each user has at most one role. Admins (`users.admin`) have every permission.
 * Shared by the server (lib/http.ts) and the panel (sidebar, page guards, buttons), so it imports nothing.
 */

export const PERMISSION_GROUPS = [
  {
    // Every user sees their own dashboard, cards and AI usage in the portal without a role; everyone's is for admins.
    label: "Everyone's data",
    adminOnly: true,
    items: [
      { key: "dashboard.view", label: "See the dashboard", hint: "Usage totals, scans per day, per-user activity." },
      { key: "cards.view", label: "See cards", hint: "Every saved card and its photos." },
      { key: "ai.view", label: "See AI usage", hint: "AI calls, tokens and cost." },
    ],
  },
  {
    label: "Users",
    // Other people's accounts: admins only. A role can't include these (roles saved with them lose them quietly).
    adminOnly: true,
    items: [
      { key: "users.view", label: "See users", hint: "The Users page and each user's page: activity, cards, AI usage and payments." },
      { key: "users.create", label: "Add users", hint: "Create app accounts." },
      { key: "users.edit", label: "Edit users", hint: "Change details and reset passwords." },
      { key: "users.remove", label: "Remove and restore users", hint: "Removed users are signed out at once." },
      { key: "users.plans", label: "Give and end plans", hint: "Without an online payment." },
      { key: "users.roles", label: "Assign roles", hint: "Only roles whose permissions they have themselves." },
    ],
  },
  {
    label: "Live map",
    items: [{ key: "network.view", label: "See the live map", hint: "Where app users with My network turned on are." }],
  },
  {
    label: "Email",
    items: [
      { key: "email.manage", label: "Manage system email", hint: "Templates, mail accounts and routing; send emails by hand." },
      { key: "email.logs", label: "See email logs", hint: "Sent, failed and scheduled emails; send failed ones again." },
    ],
  },
  {
    label: "Business",
    items: [
      { key: "plans.manage", label: "Manage plans and payments", hint: "Plans, payments and revenue." },
      { key: "settings.manage", label: "Change settings", hint: "API keys, free scans and GST invoice details." },
      { key: "roles.manage", label: "Manage roles", hint: "Create, edit and delete roles." },
    ],
  },
] as const;

export type PermissionItem = (typeof PERMISSION_GROUPS)[number]["items"][number];
export type Permission = PermissionItem["key"];

const ITEMS: readonly PermissionItem[] = PERMISSION_GROUPS.flatMap((g): readonly PermissionItem[] => g.items);

export const ALL_PERMISSIONS: Permission[] = ITEMS.map((i) => i.key);

/** What only admins may do: everything in an `adminOnly` group (the Users page and changing other accounts). */
export const ADMIN_ONLY: Permission[] = PERMISSION_GROUPS.flatMap((g): readonly PermissionItem[] => ("adminOnly" in g && g.adminOnly ? g.items : [])).map((i) => i.key);
const ADMIN_ONLY_SET = new Set<string>(ADMIN_ONLY);

/** The permissions a role may include. */
export const ROLE_PERMISSIONS: Permission[] = ALL_PERMISSIONS.filter((p) => !ADMIN_ONLY_SET.has(p));

const KNOWN = new Set<string>(ALL_PERMISSIONS);
export const isPermission = (p: unknown): p is Permission => typeof p === "string" && KNOWN.has(p);

/**
 * Keeps only the permissions a role may have, once each, in catalog order (roles saved with old names, or with
 * admin-only ones, lose them quietly).
 */
export function cleanPermissions(list: unknown): Permission[] {
  const given = new Set(Array.isArray(list) ? list.filter(isPermission) : []);
  return ROLE_PERMISSIONS.filter((p) => given.has(p));
}

export const permissionLabel = (p: string) => ITEMS.find((i) => i.key === p)?.label ?? p;

/** Who is asking: an admin has everything; anyone else has their role's permissions (none without a role). */
export type Principal = { admin?: boolean; permissions?: readonly string[] };

export function permissionsOf(p: Principal): Permission[] {
  return p.admin ? ALL_PERMISSIONS : cleanPermissions(p.permissions);
}

export function can(p: Principal | null | undefined, perm: Permission): boolean {
  return !!p && (!!p.admin || (!ADMIN_ONLY_SET.has(perm) && (p.permissions ?? []).includes(perm)));
}

/**
 * Whose data the Dashboard, Cards and AI usage show: everyone's for an admin (admin panel), only their own for anyone
 * else (user portal; no role needed), and for an admin in the portal too (?mine=1).
 */
export const ownDataOnly = (p: Principal, req?: Request) => !p.admin || (!!req && new URL(req.url).searchParams.get("mine") === "1");

/** True with any of them (a page several permissions can open). */
export const canAny = (p: Principal | null | undefined, perms: readonly Permission[]) => perms.some((perm) => can(p, perm));

/** Can open the admin panel at all: an admin, or a role with at least one permission. */
export const hasPanel = (p: Principal | null | undefined) => !!p && (!!p.admin || cleanPermissions(p.permissions).length > 0);

/** True if `me` has every one of these permissions (needed to give them to a role or a user). */
export function holdsAll(me: Principal, perms: readonly string[]): boolean {
  if (me.admin) return true;
  const mine = new Set(permissionsOf(me));
  return cleanPermissions(perms).every((p) => mine.has(p));
}

/**
 * Whether `me` may change another account (details, password, role, remove). Admins may change anyone. Anyone else
 * only accounts with strictly less access than their own: never an admin, never themselves, and never someone with
 * the same or a different set of permissions, so no one can take over an account that could do what they can't.
 * An app user without a role has no permissions, so anyone may change them (given the permission to do so).
 */
export function canManage(me: Principal & { username?: string }, target: Principal & { username?: string }): boolean {
  if (me.admin) return true;
  if (target.admin || (me.username && me.username === target.username)) return false;
  const mine = new Set(permissionsOf(me));
  const theirs = permissionsOf(target);
  return theirs.every((p) => mine.has(p)) && theirs.length < mine.size;
}

