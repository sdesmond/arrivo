import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth-helpers";
import { db } from "@/db";
import { ActivityEventType, type ActivityQuery, type ActivityRetentionReadResult } from "@/data/types";
import { decodeActivityCursor, encodeActivityCursor, readActivityPage } from "@/lib/activity-queries";
import { AppActivityViewer } from "@/components/arrivo/app-activity-viewer";
import { ActivityRetentionSettings } from "@/components/arrivo/activity-retention-settings";
import { readActivityRetention } from "@/lib/activity-retention";

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  const text = Array.isArray(value) ? value[0] : value;
  return text ? text : undefined;
}

function normalizeInstant(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const instant = new Date(value);
  // Keep unreadable values so the initial page can still report the invalid range.
  return Number.isNaN(instant.getTime()) ? value : instant.toISOString();
}

// Normalize values the Activity store already tolerates so a browser refresh can reuse the deep link's filters.
function parseQuery(params: SearchParams): ActivityQuery {
  const actorId = first(params.actor);
  const type = first(params.type);
  const known = type && (Object.values(ActivityEventType) as string[]).includes(type);
  const from = normalizeInstant(first(params.from));
  const to = normalizeInstant(first(params.to));
  const cursor = decodeActivityCursor(first(params.cursor));
  return {
    ...(actorId ? { actorId } : {}),
    ...(known ? { type: type as ActivityEventType } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(cursor ? { cursor: encodeActivityCursor(cursor.endedAt, cursor.id) } : {}),
  };
}

export default async function AdminActivityPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // The layout can be reused by client navigation; guard every page request too.
  const user = await requireAdmin();
  const query = parseQuery(await searchParams);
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
