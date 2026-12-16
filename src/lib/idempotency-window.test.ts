import { expect, it } from "vitest";
import { IDEMPOTENCY_RETENTION_HOURS, IDEMPOTENCY_RETENTION_MS } from "./idempotency-window";

it("keeps retry records for 30 days, with the milliseconds derived from the hours", () => {
  expect(IDEMPOTENCY_RETENTION_HOURS).toBe(720);
  expect(IDEMPOTENCY_RETENTION_MS).toBe(30 * 24 * 60 * 60 * 1000);
});
