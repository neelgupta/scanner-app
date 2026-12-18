import type { ActivityUser } from "@/lib/activityNames";
import { statusOf } from "@/lib/billing";
import { deps } from "@/lib/http";

/** Each user's plan state for User activity (a user with no account row yet is on free scans). */
export async function planStates(): Promise<Record<string, { plan: ActivityUser["plan"]; planName: string | null }>> {
  const [accounts, settings] = await Promise.all([deps.billing.accounts(), deps.billing.settings()]);
  const plans: Record<string, { plan: ActivityUser["plan"]; planName: string | null }> = {};
  for (const [username, acct] of Object.entries(accounts)) {
    const st = statusOf(acct, settings);
    plans[username] = {
      plan: st.unlimited ? "unlimited" : st.state === "active" ? "active" : st.state === "free" ? "free" : st.reason === "expired" ? "expired" : "none",
      planName: st.planName,
    };
  }
  return plans;
}
