// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { checkResponse, defineResponse, OMIT, ResponseSchemaError, responseChecksEnabled } from "./define-response";

interface Sample {
  id: string;
  note?: string;
  hidden?: number;
}
const sample = defineResponse<Sample>()("Sample", { id: z.string(), note: z.string().optional(), hidden: OMIT });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("names the schema and leaves omitted fields out of the object", () => {
  expect(sample.name).toBe("Sample");
  expect(sample.schema.safeParse({ id: "a" }).success).toBe(true);
  expect(sample.schema.safeParse({ id: "a", hidden: 1 }).success).toBe(false);
});

it("rejects a type field that is neither covered nor omitted", () => {
  // @ts-expect-error `hidden` is missing
  defineResponse<Sample>()("Broken", { id: z.string(), note: z.string().optional() });
});

it("accepts a matching body and drops undefined fields before checking", () => {
  expect(() => checkResponse(sample, { id: "a", note: undefined }, "GET /x")).not.toThrow();
});

it.each([
  ["wrong type", { id: 1 }, "id"],
  ["missing field", {}, "id"],
  ["extra field", { id: "a", extra: "secret" }, "extra"],
  ["no body", undefined, "(body)"],
])("throws without values for a %s", (_label, body, path) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
  let caught: unknown;
  try {
    checkResponse(sample, body, "GET /x");
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(ResponseSchemaError);
  expect((caught as ResponseSchemaError).paths).toEqual([path]);
  const logged = log.mock.calls.flat().join(" ");
  expect(logged).toContain("GET /x");
  expect(logged).toContain(path);
  expect(logged).not.toContain("secret");
});

it("does not check outside test and E2E mode", () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("E2E_MODE", "");
  expect(responseChecksEnabled()).toBe(false);
  expect(() => checkResponse(sample, { id: 1 }, "GET /x")).not.toThrow();
  vi.stubEnv("E2E_MODE", "true");
  expect(responseChecksEnabled()).toBe(true);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  expect(() => checkResponse(sample, { id: 1 }, "GET /x")).toThrow(ResponseSchemaError);
});
