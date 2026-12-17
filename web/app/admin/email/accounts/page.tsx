import { Suspense } from "react";
import { Allowed } from "../../_components/AdminShell";
import MailAccountsView from "../../_components/MailAccountsView";

export const metadata = { title: "Mail accounts · NoKard" };

export default function MailAccountsPage() {
  // The view reads ?connected / ?error (back from Google), which needs a Suspense boundary.
  return (
    <Allowed module="email" allUsers>
      <Suspense fallback={<p className="center">Loading…</p>}>
        <MailAccountsView />
      </Suspense>
    </Allowed>
  );
}
