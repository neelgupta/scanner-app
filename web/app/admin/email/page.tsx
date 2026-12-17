import { Allowed } from "../_components/AdminShell";
import EmailTemplatesView from "../_components/EmailTemplatesView";

export const metadata = { title: "Email templates · NoKard" };

export default function EmailPage() {
  return (
    <Allowed module="email" allUsers>
      <EmailTemplatesView />
    </Allowed>
  );
}
