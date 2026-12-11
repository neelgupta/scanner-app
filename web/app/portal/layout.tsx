import type { ReactNode } from "react";
import PortalShell from "./_components/PortalShell";

export const metadata = { title: "NoKard" };

/** Every /portal page (for app users) shares the login check and the sidebar. */
export default function PortalLayout({ children }: { children: ReactNode }) {
  return <PortalShell>{children}</PortalShell>;
}
