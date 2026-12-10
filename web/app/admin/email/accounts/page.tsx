import { Suspense } from "react";
import { AdminOnly } from "../../_components/AdminShell";
import MailAccountsView from "../../_components/MailAccountsView";

export const metadata = { title: "Mail accounts · NoKard" };

export default function MailAccountsPage() {
  // The view reads ?connected / ?error (back from Google), which needs a Suspense boundary.
  return (
    <AdminOnly>
      <Suspense fallback={<p className="center">Loading…</p>}>
        <MailAccountsView />
      </Suspense>
    </AdminOnly>
  );
}
