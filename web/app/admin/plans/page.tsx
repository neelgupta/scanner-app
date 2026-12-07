import { AdminOnly } from "../_components/AdminShell";
import PlansView from "../_components/PlansView";

export const metadata = { title: "Plans · NoKard" };

export default function PlansPage() {
  return (
    <AdminOnly>
      <PlansView />
    </AdminOnly>
  );
}
