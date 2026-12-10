import { AdminOnly } from "../_components/AdminShell";
import SettingsView from "../_components/SettingsView";

export const metadata = { title: "Settings · NoKard" };

export default function SettingsPage() {
  return (
    <AdminOnly>
      <SettingsView />
    </AdminOnly>
  );
}
