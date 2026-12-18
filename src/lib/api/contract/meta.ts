import { z } from "zod";
import type { ApiMeta } from "@/data/types";
import { IDEMPOTENCY_RETENTION_HOURS } from "@/lib/idempotency-window";
import { defineEndpoint } from "../endpoint";

/** Public `GET /api/v1/meta` body. Deliberately omits app version, user and environment data. */
export const API_META = {
  apiVersion: 1,
  capabilities: [
    "idempotency-key",
    "sharing-invitations",
    "app-sessions",
    "edit-conflicts",
    "live-updates",
    "stored-files",
    "stored-file-validators",
    "offline-structure-writes",
  ],
  idempotencyRetentionHours: IDEMPOTENCY_RETENTION_HOURS,
} as const satisfies ApiMeta;

/** Needs no credentials and no headers, so its route skips `apiRoute` and checks its own response. */
export const getMeta = defineEndpoint<ApiMeta>()({
  method: "GET",
  path: "/api/v1/meta",
  params: z.object({}),
  body: z.object({}),
});
