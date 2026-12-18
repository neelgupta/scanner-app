import { Allowed } from "../_components/AdminShell";
import ActivityView from "../_components/ActivityView";

export const metadata = { title: "User activity · NoKard" };

export default function ActivityPage() {
  return (
    <Allowed module="activity">
      <ActivityView />
    </Allowed>
  );
}
