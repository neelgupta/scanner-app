import { Allowed } from "../_components/AdminShell";
import NotificationsView from "../_components/NotificationsView";

export const metadata = { title: "Notifications · NoKard" };

export default function NotificationsPage() {
  return (
    <Allowed module="users">
      <NotificationsView />
    </Allowed>
  );
}
