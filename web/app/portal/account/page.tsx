import { Suspense } from "react";
import AccountView from "../_components/AccountView";

export const metadata = { title: "Email account · NoKard" };

export default function AccountPage() {
  // The view reads ?connected / ?error (back from Google), which needs a Suspense boundary.
  return (
    <Suspense fallback={<p className="center">Loading…</p>}>
      <AccountView />
    </Suspense>
  );
}
