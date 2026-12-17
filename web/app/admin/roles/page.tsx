import { Allowed } from "../_components/AdminShell";
import RolesView from "../_components/RolesView";

export const metadata = { title: "Roles · NoKard" };

export default function RolesPage() {
  return (
    <Allowed module="roles">
      <RolesView />
    </Allowed>
  );
}
