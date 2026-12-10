import { AdminOnly } from "../../_components/AdminShell";
import RoutingView from "../../_components/RoutingView";

export const metadata = { title: "Email routing · NoKard" };

export default function RoutingPage() {
  return (
    <AdminOnly>
      <RoutingView />
    </AdminOnly>
  );
}
