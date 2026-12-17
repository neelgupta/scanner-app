import { Allowed } from "../_components/AdminShell";
import SettingsView from "../_components/SettingsView";

export const metadata = { title: "Settings · NoKard" };

export default function SettingsPage() {
  return (
    <Allowed module="settings">
      <SettingsView />
    </Allowed>
  );
}
