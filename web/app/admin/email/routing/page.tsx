import { Allowed } from "../../_components/AdminShell";
import RoutingView from "../../_components/RoutingView";

export const metadata = { title: "Email routing · NoKard" };

export default function RoutingPage() {
  return (
    <Allowed module="email" allUsers>
      <RoutingView />
    </Allowed>
  );
}
