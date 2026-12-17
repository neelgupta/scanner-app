import { Allowed } from "../../_components/AdminShell";
import CardDetailView from "../../_components/CardDetailView";

export const metadata = { title: "Card · NoKard" };

export default async function CardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Allowed module="cards">
      <CardDetailView id={id} />
    </Allowed>
  );
}
