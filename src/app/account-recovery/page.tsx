import { redirect } from "next/navigation";
import { AdminRecoveryPageClient } from "./page-client";

export const dynamic = "force-dynamic";

interface AdminRecoveryPageProps {
  searchParams: Promise<{ token?: string | string[] }>;
}

export default async function AdminRecoveryPage({ searchParams }: AdminRecoveryPageProps) {
  const { token } = await searchParams;
  if (typeof token === "string") return redirect(`/account-recovery/open?token=${encodeURIComponent(token)}`);
  return <AdminRecoveryPageClient />;
}
