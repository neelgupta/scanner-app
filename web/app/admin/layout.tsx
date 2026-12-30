import type { ReactNode } from "react";
import AdminShell from "./_components/AdminShell";
import "../globals.css";

export const metadata = { title: "NoKard" };

/** Every /admin page shares the login check and the sidebar. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
