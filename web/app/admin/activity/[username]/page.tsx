import { Suspense } from "react";
import { Allowed } from "../../_components/AdminShell";
import ActivityUserView from "../../_components/ActivityUserView";

export const metadata = { title: "User activity · NoKard" };

export default async function ActivityUserPage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  // The view keeps its filters in the address (?group=&channel=&range=&page=), which needs a Suspense boundary.
  return (
    <Allowed module="activity">
      <Suspense fallback={<p className="center">Loading…</p>}>
        <ActivityUserView username={decodeURIComponent(username)} />
      </Suspense>
    </Allowed>
  );
}
