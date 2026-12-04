"use client";

import type { ActivityEventSummary } from "@/data/types";
import type { Metric } from "@/lib/overview-metric";
import { api } from "@/lib/api/client";
import { getOverviewMetric, type OverviewMetricId } from "@/lib/api/contract/admin";
import { MetricRow } from "./metric-row";
import { RecentAdminActions } from "./recent-admin-actions";
import { RefreshableMetric } from "./refreshable-metric";

export interface OverviewMetricsProps {
  version: Metric<string>;
  database: Metric<string>;
  storage: Metric<string>;
  uploadBytes: Metric<number>;
  users: Metric<number>;
  admins: Metric<number>;
  pending: Metric<number>;
  trips: Metric<number>;
  documents: Metric<number>;
  failedSignIns: Metric<number>;
  adminActions: Metric<ActivityEventSummary[]>;
}

function refreshMetric<Value>(metric: OverviewMetricId) {
  return () => api(getOverviewMetric, { params: { metric }, body: {} }) as Promise<Metric<Value>>;
}

export function OverviewMetrics({
  version,
  database,
  storage,
  uploadBytes,
  users,
  admins,
  pending,
  trips,
  documents,
  failedSignIns,
  adminActions,
}: OverviewMetricsProps) {
  const rows: {
    label: string;
    initialMetric: Metric<string | number>;
    refresh: () => Promise<Metric<string | number>>;
    format?: "bytes";
  }[] = [
    { label: "Version", initialMetric: version, refresh: refreshMetric("version") },
    { label: "Database", initialMetric: database, refresh: refreshMetric("database") },
    { label: "Document storage", initialMetric: storage, refresh: refreshMetric("storage") },
    { label: "Upload storage", initialMetric: uploadBytes, refresh: refreshMetric("upload-bytes"), format: "bytes" },
    { label: "Users", initialMetric: users, refresh: refreshMetric("users") },
    { label: "Admins", initialMetric: admins, refresh: refreshMetric("admins") },
    { label: "Pending setup", initialMetric: pending, refresh: refreshMetric("pending") },
    { label: "Trips", initialMetric: trips, refresh: refreshMetric("trips") },
    { label: "Documents", initialMetric: documents, refresh: refreshMetric("documents") },
    { label: "Failed sign-ins (24 hours)", initialMetric: failedSignIns, refresh: refreshMetric("failed-sign-ins") },
  ];
  return (
    <dl
      className="m-0 mt-2 grid gap-3"
      style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 16rem), 1fr))" }}
    >
      {rows.map(({ label, initialMetric, refresh, format }) => (
        <RefreshableMetric key={label} label={label} initialMetric={initialMetric} refresh={refresh}>
          {(metric, controls, stale) => (
            <MetricRow label={label} metric={metric} format={format} controls={controls} stale={stale} />
          )}
        </RefreshableMetric>
      ))}
      <RefreshableMetric
        label="Recent admin actions"
        initialMetric={adminActions}
        refresh={refreshMetric("admin-actions")}
      >
        {(metric, controls, stale) => <RecentAdminActions metric={metric} controls={controls} stale={stale} />}
      </RefreshableMetric>
    </dl>
  );
}
