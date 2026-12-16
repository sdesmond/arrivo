import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/db";
import type { ActivityRetentionReadResult } from "@/data/types";
import { parseActivityQuery, type ActivitySearchParams } from "@/lib/activity-deep-link";
import { readActivityPage } from "@/lib/activity-queries";
import { AppActivityViewer } from "@/components/arrivo/app-activity-viewer";
import { ActivityRetentionSettings } from "@/components/arrivo/activity-retention-settings";
import { readActivityRetention } from "@/lib/activity-retention";

export default async function AdminActivityPage({ searchParams }: { searchParams: Promise<ActivitySearchParams> }) {
  // The layout can be reused by client navigation; guard every page request too.
  const user = await requireAdmin();
  const query = parseActivityQuery(await searchParams);
  const result = await readActivityPage(db, user.id!, query);
  if (result.status === "forbidden") notFound();
  let retention: ActivityRetentionReadResult;
  try {
    retention = await readActivityRetention(db, user.id!);
  } catch {
    retention = { status: "unavailable" };
  }
  if (retention.status === "forbidden") notFound();
  return (
    <section
      aria-labelledby="admin-activity-heading"
      className="rounded-lg border p-4"
      style={{ borderColor: "var(--line)", background: "var(--surface)" }}
    >
      <h2 id="admin-activity-heading" className="font-semibold text-fg">
        Activity
      </h2>
      <ActivityRetentionSettings initial={retention} />
      <AppActivityViewer initialQuery={query} initialPage={result} />
    </section>
  );
}
