import { Suspense } from "react";
import CardsView from "../_components/CardsView";

export const metadata = { title: "Cards · NoCard admin" };

export default function CardsPage() {
  // CardsView reads its filters from the address, which needs a Suspense boundary.
  return (
    <Suspense fallback={<p className="center">Loading…</p>}>
      <CardsView />
    </Suspense>
  );
}
