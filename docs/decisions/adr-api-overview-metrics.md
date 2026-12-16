# Move overview metric refresh to read endpoints during its API slice

Date: 2026-11-07. Status: implemented.

Implemented. Supersedes [per-metric server-action transport](adr-overview-metrics-refresh-through-per-metric-server-actions-without-persistence.md) for the later admin API migration. Independent metrics become authorized GET endpoints. Keep existing readers, independent refresh/retry, stale last successful values and checked timestamps; do not persist measurements.

Implemented by `GET /api/v1/admin/overview/:metric` (documented in [API v1](../api-v1.md#get-apiv1adminoverviewmetric)). The Overview client refreshes each metric through it, the per-metric server actions are gone, and the admin guard (`admin: true` on `apiRoute`) answers a non-admin 403 `forbidden`.

Source: [API direction and phase 0 decisions](../plans/mobile-api.md).
