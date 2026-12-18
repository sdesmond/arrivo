import { expect, it } from "vitest";
import { API_META, getMeta } from "./meta";

it("exposes only the API version, capabilities and retry window", () => {
  expect(API_META).toEqual({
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
    idempotencyRetentionHours: 720,
  });
  expect(Object.keys(API_META)).toEqual(["apiVersion", "capabilities", "idempotencyRetentionHours"]);
});

it("is a GET with no params and no query", () => {
  expect(`${getMeta.method} ${getMeta.path}`).toBe("GET /api/v1/meta");
  expect(getMeta.params.parse({})).toEqual({});
  expect(getMeta.body.parse({})).toEqual({});
});
