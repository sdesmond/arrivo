/// <reference types="vite/client" />
// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { Endpoint } from "./endpoint";

// One body-error rule for every JSON endpoint: malformed JSON or a non-object body is 400 `bad_request`. The request
// never reaches a handler, so each real route file is imported and called with the session and limits stubbed out.
vi.mock("@/lib/api/auth", () => ({
  requireApiUser: vi.fn(async () => ({ userId: "user-1", sessionVersion: 1 })),
  requireApiAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/rate-limit")>()),
  assertWithinRateLimit: vi.fn(),
}));
vi.mock("@/lib/activity-maintenance", () => ({ scheduleActivityMaintenance: vi.fn() }));

const contracts = import.meta.glob(["/src/lib/api/contract/*.ts", "!/src/lib/api/contract/*.test.ts"], {
  eager: true,
}) as Record<string, Record<string, unknown>>;
const routes = import.meta.glob("/src/app/api/v1/**/route.ts") as Record<
  string,
  () => Promise<Record<string, unknown>>
>;

const UUID = "123e4567-e89b-12d3-a456-426614174000";

function isEndpoint(value: unknown): value is Endpoint<unknown, never, never> {
  return typeof value === "object" && value !== null && "method" in value && "path" in value && "body" in value;
}

function jsonEndpoints(): { method: string; path: string }[] {
  const found = new Map<string, { method: string; path: string }>();
  for (const moduleExports of Object.values(contracts))
    for (const value of Object.values(moduleExports))
      if (isEndpoint(value) && value.method !== "GET" && !value.multipart)
        found.set(`${value.method} ${value.path}`, { method: value.method, path: value.path });
  return [...found.values()];
}

function routeFileFor(path: string): string {
  return `/src/app${path.replace(/:([A-Za-z]+)/g, "[$1]")}/route.ts`;
}

const endpoints = jsonEndpoints();

it("finds the JSON endpoints", () => {
  expect(endpoints.length).toBeGreaterThan(50);
});

describe("every JSON endpoint answers a malformed or non-object body 400 bad_request", () => {
  it.each(endpoints.map((endpoint) => [`${endpoint.method} ${endpoint.path}`, endpoint] as const))(
    "%s",
    async (_label, endpoint) => {
      const load = routes[routeFileFor(endpoint.path)];
      expect(load, `missing route file for ${endpoint.path}`).toBeDefined();
      const handler = (await load())[endpoint.method] as
        ((request: Request, context: { params: Promise<Record<string, string>> }) => Promise<Response>) | undefined;
      expect(handler, `route file for ${endpoint.path} lacks ${endpoint.method}`).toBeTypeOf("function");
      const params = Object.fromEntries([...endpoint.path.matchAll(/:([A-Za-z]+)/g)].map((match) => [match[1], UUID]));
      for (const body of ["{", "[]", '"x"', "null"]) {
        const response = await handler!(
          new Request(`https://arrivo.test${endpoint.path}`, {
            method: endpoint.method,
            headers: {
              "content-type": "application/json",
              "x-arrivo-client": "web",
              "sec-fetch-site": "same-origin",
            },
            body,
          }),
          { params: Promise.resolve(params) }
        );
        expect(response.status, `${endpoint.method} ${endpoint.path} body ${body}`).toBe(400);
        expect((await response.json()).error.code).toBe("bad_request");
      }
    }
  );
});
