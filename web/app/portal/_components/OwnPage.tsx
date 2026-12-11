"use client";

/**
 * The admin panel's Dashboard and Cards pages, shown in the portal for the signed-in user: the same pages, with the
 * portal's login, links that stay in the portal, and only this account's data (the server checks that too).
 */
import type { ReactNode } from "react";
import type { Permission } from "@/lib/permissions";
import { AdminCtx } from "../../admin/_components/client";
import { usePortal } from "./client";

export default function OwnPage({ children }: { children: ReactNode }) {
  const { me, onExpired } = usePortal();
  const asMe = { username: me.username, name: me.name, admin: me.admin, role: null, permissions: me.permissions as Permission[] };
  return <AdminCtx.Provider value={{ me: asMe, onExpired, base: "/portal" }}>{children}</AdminCtx.Provider>;
}
