import { Allowed } from "../../_components/AdminShell";
import MyEmailView from "../../_components/MyEmailView";

export const metadata = { title: "Gmail account · NoKard" };

export default function Page() {
  return (
    <Allowed module="email">
      <MyEmailView tab="account" />
    </Allowed>
  );
}
