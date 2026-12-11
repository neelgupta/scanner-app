import { Suspense } from "react";
import CardsView from "../../admin/_components/CardsView";
import OwnPage from "../_components/OwnPage";

export const metadata = { title: "Your cards · NoKard" };

export default function PortalCardsPage() {
  // The filters are in the address, which needs a Suspense boundary.
  return (
    <OwnPage>
      <Suspense fallback={<p className="center">Loading…</p>}>
        <CardsView />
      </Suspense>
    </OwnPage>
  );
}
