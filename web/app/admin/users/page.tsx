import { Suspense } from "react";
import UsersView from "../_components/UsersView";

export const metadata = { title: "Users · NoKard admin" };

export default function UsersPage() {
  // UsersView reads ?q=&filter=&sort= from the address, which needs a Suspense boundary.
  return (
    <Suspense fallback={<p className="center">Loading…</p>}>
      <UsersView />
    </Suspense>
  );
}
