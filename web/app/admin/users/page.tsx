import { Allowed } from "../_components/AdminShell";
import { Suspense } from "react";
import UsersView from "../_components/UsersView";

export const metadata = { title: "Users · NoKard" };

export default function UsersPage() {
  // UsersView reads ?q=&filter=&sort= from the address, which needs a Suspense boundary.
  return (
    <Allowed module="users">
      <Suspense fallback={<p className="center">Loading…</p>}>
        <UsersView />
      </Suspense>
    </Allowed>
  );
}
