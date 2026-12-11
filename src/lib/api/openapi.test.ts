// @vitest-environment node
/// <reference types="vite/client" />
import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { Validator } from "@seriousme/openapi-schema-validator";
import { defineEndpoint, type Endpoint } from "./endpoint";

// Loads every v1 route with a recording `apiRoute` (as idempotency-expiry-cap.test.ts does), builds the OpenAPI
// document from the contracts and options it finds, and compares it with docs/openapi.json. The document is generated
// by running this file with Vitest's update flag: `npm run api:openapi`.

interface Registration {
  endpoint: Endpoint<unknown, z.ZodType, z.ZodType>;
  options: {
    idempotent?: unknown;
    etag?: boolean;
    ifMatch?: boolean;
    admin?: boolean;
    allowEnrollment?: boolean;
    webOnly?: boolean;
    public?: boolean;
    response?: { name: string; schema: z.ZodType };
  };
}
const { registrations } = vi.hoisted(() => ({ registrations: [] as unknown[] }));
vi.mock("@/lib/api/route", () => ({
  apiRoute: (...args: [unknown, unknown, unknown?]): (() => undefined) => {
    registrations.push({ endpoint: args[0], options: args[2] ?? {} });
    return () => undefined;
  },
}));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/api/auth", () => ({ requireApiUser: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ assertTripAccess: vi.fn() }));

import { buildOpenApi, OPENAPI_COMMAND, pendingDrift, type OpenApiRoute } from "./openapi";
import { getMeta } from "./contract/meta";
import { getStaticMap } from "./contract/maps";
import { metaResponse } from "./response/meta";
import { errorResponseSchema } from "./response/error";
import { PENDING_RESPONSE_SCHEMAS } from "./response/pending";

const contractModules = import.meta.glob(["./contract/*.ts", "!./contract/*.test.ts"], { eager: true }) as Record<
  string,
  Record<string, unknown>
>;

// The two v1 routes that skip `apiRoute` (see handler-coverage.test.ts), so nothing records their options.
const UNWRAPPED = new Map<unknown, Pick<OpenApiRoute, "auth" | "response">>([
  [getMeta, { auth: "none", response: metaResponse }],
  [getStaticMap, { auth: "map-tile" }],
]);

function collectRoutes(): OpenApiRoute[] {
  const recorded = registrations as Registration[];
  const routes: OpenApiRoute[] = [];
  const names = new Set<string>();
  for (const exported of Object.values(contractModules)) {
    for (const [name, value] of Object.entries(exported)) {
      if (value === null || typeof value !== "object" || !("method" in value) || !("path" in value)) continue;
      if (names.has(name)) throw new Error(`Two contracts are both exported as ${name}.`);
      names.add(name);
      const endpoint = value as Endpoint<unknown, z.ZodType, z.ZodType>;
      const unwrapped = UNWRAPPED.get(value);
      // Matched by method and path: a route may spread its contract to tighten the body.
      const matches = recorded.filter(
        (registration) =>
          registration.endpoint.method === endpoint.method && registration.endpoint.path === endpoint.path
      );

      if (unwrapped) {
        routes.push({
          operationId: name,
          endpoint,
          idempotent: false,
          etag: false,
          ifMatch: false,
          admin: false,
          allowEnrollment: false,
          webOnly: false,
          ...unwrapped,
        });
        continue;
      }
      if (matches.length !== 1)
        throw new Error(`${name} must be registered by exactly one route, found ${matches.length}.`);
      const { options } = matches[0];
      routes.push({
        operationId: name,
        endpoint,
        auth: options.public ? "public" : "session",
        idempotent: options.idempotent !== undefined,
        etag: options.etag === true,
        ifMatch: options.ifMatch === true,
        admin: options.admin === true,
        allowEnrollment: options.allowEnrollment === true,
        webOnly: options.webOnly === true,
        ...(options.response ? { response: options.response } : {}),
      });
    }
  }
  return routes;
}

let routes: OpenApiRoute[];
let document: Record<string, unknown>;
beforeAll(async () => {
  const loaders = import.meta.glob("/src/app/api/v1/**/route.ts");
  await Promise.all(Object.values(loaders).map((load) => load()));
  routes = collectRoutes();
  document = buildOpenApi(routes, errorResponseSchema) as Record<string, unknown>;
}, 60_000);

const stubRoute = (
  endpoint: Endpoint<unknown, z.ZodType, z.ZodType>,
  extra: Partial<OpenApiRoute> = {}
): OpenApiRoute => ({
  operationId: "stub",
  endpoint,
  auth: "session",
  idempotent: false,
  etag: false,
  ifMatch: false,
  admin: false,
  allowEnrollment: false,
  webOnly: false,
  ...extra,
});
const stubEndpoint = defineEndpoint<unknown>()({
  method: "POST",
  path: "/api/v1/things/:thingId",
  params: z.object({ thingId: z.uuid() }),
  body: z.strictObject({ name: z.string() }),
});

describe("docs/openapi.json", () => {
  it("matches the contracts and route options", async () => {
    const text = `${JSON.stringify(document, null, 2)}\n`;
    try {
      await expect(text).toMatchFileSnapshot("../../../docs/openapi.json");
    } catch (error) {
      throw new Error(`docs/openapi.json is out of date. Run \`${OPENAPI_COMMAND}\` and commit the result.`, {
        cause: error,
      });
    }
  });

  it("is a valid OpenAPI 3.1 document", async () => {
    const result = await new Validator().validate(document as never);
    expect(result.errors ?? []).toEqual([]);
    expect(result.valid).toBe(true);
    expect(document.openapi).toBe("3.1.0");
  });

  it("lists every v1 method and path", () => {
    const listed = Object.entries(document.paths as Record<string, Record<string, unknown>>)
      .flatMap(([path, methods]) => Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`))
      .sort();
    const expected = routes.map(
      (route) => `${route.endpoint.method} ${route.endpoint.path.replace(/:(\w+)/g, "{$1}")}`
    );
    expect(listed).toEqual(expected.sort());
    expect(listed.length).toBeGreaterThan(100);
  });

  it("describes auth, admin, Idempotency-Key, ETag, multipart and the error envelope", () => {
    const paths = document.paths as Record<string, Record<string, Record<string, unknown>>>;
    const operation = (path: string, method: string) => JSON.stringify(paths[path][method]);
    expect(operation("/api/v1/meta", "get")).toContain('"security":[]');
    expect(operation("/api/v1/events/{eventId}", "patch")).toContain("Idempotency-Key");
    expect(operation("/api/v1/events/{eventId}", "patch")).toContain("#/components/schemas/TripEvent");
    expect(operation("/api/v1/trips/{tripId}", "get")).toContain('"304"');
    expect(operation("/api/v1/maps/static", "get")).toContain("image/*");
    expect(operation("/api/v1/auth/session", "post")).toContain('"required":true,"description":"Names the kind');
    expect(JSON.stringify(paths)).toContain("multipart/form-data");
    expect(JSON.stringify(paths)).toContain('"x-arrivo-admin":true');
    expect(JSON.stringify(paths)).toContain('"x-arrivo-allow-enrollment":true');
    expect(JSON.stringify(document.components)).toContain('"ErrorEnvelope"');
  });

  it("leaves response objects open and request bodies closed", () => {
    const components = document.components as { schemas: Record<string, { additionalProperties?: boolean }> };
    expect(components.schemas.TripEvent.additionalProperties).toBeUndefined();
    const paths = document.paths as Record<
      string,
      Record<string, { requestBody: { content: Record<string, { schema: { additionalProperties?: boolean } }> } }>
    >;
    expect(
      paths["/api/v1/events/{eventId}"].patch.requestBody.content["application/json"].schema.additionalProperties
    ).toBe(false);
  });
});

describe("buildOpenApi", () => {
  const build = (route: OpenApiRoute) => buildOpenApi([route], errorResponseSchema);

  it("changes when a route option, contract or response schema changes (stale file)", () => {
    const base = JSON.stringify(build(stubRoute(stubEndpoint)));
    expect(JSON.stringify(build(stubRoute(stubEndpoint, { idempotent: true })))).not.toBe(base);
    expect(JSON.stringify(build(stubRoute({ ...stubEndpoint, body: z.strictObject({ title: z.string() }) })))).not.toBe(
      base
    );
    const schema = { name: "Thing", schema: z.strictObject({ id: z.string() }) };
    const withSchema = JSON.stringify(build(stubRoute(stubEndpoint, { response: schema })));
    expect(withSchema).not.toBe(base);
    expect(
      JSON.stringify(
        build(stubRoute(stubEndpoint, { response: { ...schema, schema: z.strictObject({ id: z.number() }) } }))
      )
    ).not.toBe(withSchema);
  });

  it("throws naming the endpoint when a contract has no JSON Schema form", () => {
    const custom = { ...stubEndpoint, body: z.object({ kind: z.custom<string>(() => true) }) };
    expect(() => build(stubRoute(custom, { operationId: "makeThing" }))).toThrow(
      /POST \/api\/v1\/things\/:thingId \(makeThing\): its body has no JSON Schema form/
    );
  });

  it("throws when two response schemas share a name or one operation is listed twice", () => {
    const first = { name: "Same", schema: z.strictObject({ a: z.string() }) };
    const second = { name: "Same", schema: z.strictObject({ b: z.string() }) };
    const other = { ...stubEndpoint, path: "/api/v1/other/:thingId" };
    expect(() =>
      buildOpenApi(
        [stubRoute(stubEndpoint, { response: first }), stubRoute(other, { response: second })],
        errorResponseSchema
      )
    ).toThrow("Two response schemas are both named Same.");
    expect(() => buildOpenApi([stubRoute(stubEndpoint), stubRoute(stubEndpoint)], errorResponseSchema)).toThrow(
      "described twice"
    );
  });

  it("refuses a schema that needs shared definitions", () => {
    type Tree = { children: Tree[] };
    const tree: z.ZodType<Tree> = z.lazy(() => z.object({ children: z.array(tree) }));
    expect(() => build(stubRoute({ ...stubEndpoint, body: tree }))).toThrow("needs shared definitions");
  });

  it("documents ETag and If-None-Match on an etag route with or without a response schema", () => {
    const schema = { name: "Thing", schema: z.strictObject({ id: z.string() }) };
    for (const response of [undefined, schema]) {
      const text = JSON.stringify(build(stubRoute(stubEndpoint, { etag: true, ...(response ? { response } : {}) })));
      expect(text).toContain('"If-None-Match"');
      expect(text).toContain('"headers":{"ETag"');
    }
    expect(JSON.stringify(build(stubRoute(stubEndpoint)))).not.toContain("If-None-Match");
  });

  it("documents If-Match and a 412 response only on an opted-in route", () => {
    const text = JSON.stringify(build(stubRoute(stubEndpoint, { ifMatch: true })));
    expect(text).toContain('"If-Match"');
    expect(text).toContain('"412"');
    const plain = JSON.stringify(build(stubRoute(stubEndpoint)));
    expect(plain).not.toContain("If-Match");
    expect(plain).not.toContain('"412"');
  });

  it("limits X-Arrivo-Client to web on a web-only public route", () => {
    const publicRoute = (webOnly: boolean) =>
      JSON.stringify(build(stubRoute(stubEndpoint, { auth: "public", webOnly })));
    expect(publicRoute(true)).toContain('"enum":["web"]');
    expect(publicRoute(false)).toContain('"enum":["web","app"]');
  });

  it("describes a 204 route and a null-able route", () => {
    const text = JSON.stringify(build(stubRoute({ ...stubEndpoint, status: 204 })));
    expect(text).toContain('"204":{"description":"Success with no body."}');
    expect(JSON.stringify(build(stubRoute({ ...stubEndpoint, noContentWhenNull: true })))).toContain('"204"');
  });
});

describe("response schema list", () => {
  it("equals the endpoints that have no response schema, so it can only shrink", () => {
    const { unlisted, stale } = pendingDrift(routes, PENDING_RESPONSE_SCHEMAS);
    expect(unlisted, `Add a response schema (preferred) to: ${unlisted.join(", ")}`).toEqual([]);
    expect(stale, `Remove from response/pending.ts, they have a schema now: ${stale.join(", ")}`).toEqual([]);
  });

  it("names a new endpoint that has no schema and is not listed", () => {
    expect(pendingDrift([stubRoute(stubEndpoint)], []).unlisted).toEqual(["POST /api/v1/things/:thingId"]);
    expect(pendingDrift([stubRoute(stubEndpoint)], ["POST /api/v1/things/:thingId", "GET /gone"]).stale).toEqual([
      "GET /gone",
    ]);
    expect(
      pendingDrift(
        [stubRoute(stubEndpoint, { response: { name: "Thing", schema: z.object({}) } })],
        ["POST /api/v1/things/:thingId"]
      )
    ).toEqual({ unlisted: [], stale: ["POST /api/v1/things/:thingId"] });
  });
});
