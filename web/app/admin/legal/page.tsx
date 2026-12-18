import { Allowed } from "../_components/AdminShell";
import LegalView from "../_components/LegalView";

export const metadata = { title: "Legal pages · NoKard" };

export default function LegalPagesPage() {
  return (
    <Allowed module="legal">
      <LegalView />
    </Allowed>
  );
}
