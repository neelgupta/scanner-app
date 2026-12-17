import { Allowed } from "../_components/AdminShell";
import { Suspense } from "react";
import CardsView from "../_components/CardsView";

export const metadata = { title: "Cards · NoKard" };

export default function CardsPage() {
  // CardsView reads its filters from the address, which needs a Suspense boundary.
  return (
    <Allowed module="cards">
      <Suspense fallback={<p className="center">Loading…</p>}>
        <CardsView />
      </Suspense>
    </Allowed>
  );
}
