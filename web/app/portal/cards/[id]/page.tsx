import CardDetailView from "../../../admin/_components/CardDetailView";
import OwnPage from "../../_components/OwnPage";

export const metadata = { title: "Card · NoKard" };

export default async function PortalCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <OwnPage>
      <CardDetailView id={id} />
    </OwnPage>
  );
}
