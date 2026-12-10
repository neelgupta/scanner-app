import { AdminOnly } from "../../_components/AdminShell";
import EmailLogsView from "../../_components/EmailLogsView";

export const metadata = { title: "Email logs · NoKard" };

export default function EmailLogsPage() {
  return (
    <AdminOnly>
      <EmailLogsView />
    </AdminOnly>
  );
}
