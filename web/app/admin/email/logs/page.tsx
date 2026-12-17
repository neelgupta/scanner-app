import { Allowed } from "../../_components/AdminShell";
import EmailLogsView from "../../_components/EmailLogsView";

export const metadata = { title: "Email logs · NoKard" };

export default function EmailLogsPage() {
  return (
    <Allowed module="email">
      <EmailLogsView />
    </Allowed>
  );
}
