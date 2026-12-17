import { Allowed } from "./_components/AdminShell";
import { Suspense } from "react";
import DashboardView from "./_components/DashboardView";

export const metadata = { title: "Dashboard · NoKard" };

export default function DashboardPage() {
  // DashboardView reads ?range=&from=&to= from the address, which needs a Suspense boundary.
  return (
    <Allowed module="dashboard">
      <Suspense fallback={<p className="center">Loading…</p>}>
        <DashboardView />
      </Suspense>
    </Allowed>
  );
}
