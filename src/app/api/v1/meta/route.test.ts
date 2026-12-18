import { afterEach, expect, it, vi } from "vitest";

const { requireApiUser } = vi.hoisted(() => ({ requireApiUser: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser }));
import { GET } from "./route";

afterEach(() => {
  vi.doUnmock("@/lib/api/response/meta");
  vi.resetModules();
});

it("returns the API metadata as uncached JSON, advertising app sessions", async () => {
  const response = GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("Content-Type")).toContain("application/json");
  await expect(response.json()).resolves.toEqual({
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
});

it("never authenticates the caller", () => {
  GET();
  expect(requireApiUser).not.toHaveBeenCalled();
});

it("answers 500 server_error when the body does not match its schema", async () => {
  vi.resetModules();
  const { z } = await import("zod");
  vi.doMock("@/lib/api/response/meta", async () => {
    const { defineResponse } = await import("@/lib/api/response/define-response");
    return { metaResponse: defineResponse<{ apiVersion: number }>()("Narrow", { apiVersion: z.number() }) };
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const { GET: strictGet } = await import("./route");
  const response = strictGet();
  expect(response.status).toBe(500);
  expect((await response.json()).error.code).toBe("server_error");
});
