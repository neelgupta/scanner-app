import { Allowed } from "../../_components/AdminShell";
import { Suspense } from "react";
import UserDetailView from "../../_components/UserDetailView";

export const metadata = { title: "User · NoKard" };

export default async function UserPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  // The view reads its filters (?range=&provider=&purpose=&status=) from the address, which needs a Suspense boundary.
  return (
    <Allowed module="users">
      <Suspense fallback={<p className="center">Loading…</p>}>
        <UserDetailView username={decodeURIComponent(username)} />
      </Suspense>
    </Allowed>
  );
}
