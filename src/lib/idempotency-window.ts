/**
 * How long an API replay record, deletion record or invitation intent stays usable. Database-free so the public `meta`
 * contract can report it; `idempotency-retention.ts` re-exports it for the sweep and every consumer.
 */
export const IDEMPOTENCY_RETENTION_HOURS = 30 * 24;
export const IDEMPOTENCY_RETENTION_MS = IDEMPOTENCY_RETENTION_HOURS * 60 * 60 * 1000;
