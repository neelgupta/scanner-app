import { Suspense } from "react";
import { AdminOnly } from "../_components/AdminShell";
import ReportsView from "../_components/ReportsView";

export const metadata = { title: "Reports · NoKard" };

export default function ReportsPage() {
  // ReportsView reads ?range=&group=&chart= from the address, which needs a Suspense boundary.
  return (
    <AdminOnly>
      <Suspense fallback={<p className="center">Loading…</p>}>
        <ReportsView />
      </Suspense>
    </AdminOnly>
  );
}
