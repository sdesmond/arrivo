import { AccountSetupFlow } from "@/components/arrivo/account-setup-flow";

export const dynamic = "force-dynamic";

// The setup cookie is scoped to /api/v1/account-setup, so this page cannot read it. The client asks the status
// endpoint, which revalidates the link against the database on every request and clears a stale cookie itself.
export default function AccountSetupPage() {
  return <AccountSetupFlow />;
}
