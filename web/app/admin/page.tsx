import { Suspense } from "react";
import DashboardView from "./_components/DashboardView";

export const metadata = { title: "Dashboard · NoKard admin" };

export default function DashboardPage() {
  // DashboardView reads ?range=&from=&to= from the address, which needs a Suspense boundary.
  return (
    <Suspense fallback={<p className="center">Loading…</p>}>
      <DashboardView />
    </Suspense>
  );
}
