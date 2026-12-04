import CardDetailView from "../../_components/CardDetailView";

export const metadata = { title: "Card · NoKard admin" };

export default async function CardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CardDetailView id={id} />;
}
