import { Suspense } from "react";
import DashboardView from "../../admin/_components/DashboardView";
import OwnPage from "../_components/OwnPage";

export const metadata = { title: "Dashboard · NoKard" };

export default function PortalDashboardPage() {
  // The date range is in the address, which needs a Suspense boundary.
  return (
    <OwnPage>
      <Suspense fallback={<p className="center">Loading…</p>}>
        <DashboardView />
      </Suspense>
    </OwnPage>
  );
}
