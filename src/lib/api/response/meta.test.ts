// @vitest-environment node
import { expect, it } from "vitest";
import { API_META } from "../contract/meta";
import { metaResponse } from "./meta";

it("matches the meta body", () => {
  expect(metaResponse.schema.safeParse(API_META).success).toBe(true);
});

it("rejects an undocumented field", () => {
  expect(metaResponse.schema.safeParse({ ...API_META, version: "1.2.3" }).success).toBe(false);
});

it("rejects an unknown capability", () => {
  expect(metaResponse.schema.safeParse({ ...API_META, capabilities: ["teleportation"] }).success).toBe(false);
});
