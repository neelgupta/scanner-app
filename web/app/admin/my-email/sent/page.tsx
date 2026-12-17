import { Allowed } from "../../_components/AdminShell";
import MyEmailView from "../../_components/MyEmailView";

export const metadata = { title: "Sent emails · NoKard" };

export default function Page() {
  return (
    <Allowed module="email">
      <MyEmailView tab="sent" />
    </Allowed>
  );
}
