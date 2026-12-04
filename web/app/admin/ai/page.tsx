import { Suspense } from "react";
import AiUsageView from "../_components/AiUsageView";

export const metadata = { title: "AI usage · NoKard admin" };

export default function AiUsagePage() {
  // AiUsageView reads ?range=&user=&provider=&purpose= from the address, which needs a Suspense boundary.
  return (
    <Suspense fallback={<p className="center">Loading…</p>}>
      <AiUsageView />
    </Suspense>
  );
}
