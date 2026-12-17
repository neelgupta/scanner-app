import { Allowed } from "../_components/AdminShell";
import NetworkView from "../_components/NetworkView";

export const metadata = { title: "Live map · NoKard" };

export default function NetworkPage() {
  return (
    <Allowed module="network">
      <NetworkView />
    </Allowed>
  );
}
