import { Suspense } from "react";
import MailAccountsView from "../../_components/MailAccountsView";

export const metadata = { title: "Mail accounts · NoKard" };

export default function MailAccountsPage() {
  // The view reads ?connected / ?error (back from Google), which needs a Suspense boundary.
  return (
    <Suspense fallback={<p className="center">Loading…</p>}>
      <MailAccountsView />
    </Suspense>
  );
}
