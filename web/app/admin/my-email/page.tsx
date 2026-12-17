import { Allowed } from "../_components/AdminShell";
import MyEmailView from "../_components/MyEmailView";

export const metadata = { title: "My email · NoKard" };

export default function Page() {
  return (
    <Allowed module="email">
      <MyEmailView tab="templates" />
    </Allowed>
  );
}
