import UserDetailView from "../../_components/UserDetailView";

export const metadata = { title: "User · NoCard admin" };

export default async function UserPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return <UserDetailView username={decodeURIComponent(username)} />;
}
