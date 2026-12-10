import { AdminOnly } from "../_components/AdminShell";
import EmailTemplatesView from "../_components/EmailTemplatesView";

export const metadata = { title: "Email templates · NoKard" };

export default function EmailPage() {
  return (
    <AdminOnly>
      <EmailTemplatesView />
    </AdminOnly>
  );
}
