import type { ReactNode } from "react";
import AdminShell from "./_components/AdminShell";

export const metadata = { title: "NoCard admin" };

/** Every /admin page shares the login check and the sidebar. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
