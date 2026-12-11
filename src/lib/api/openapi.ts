import { z } from "zod";
import type { Endpoint } from "./endpoint";

type JsonSchema = Record<string, unknown>;
type AnyEndpoint = Endpoint<unknown, z.ZodType, z.ZodType>;

/** What the builder needs to know about one v1 operation; the test collects it from the real routes. */
export interface OpenApiRoute {
  /** The contract's export name. */
  operationId: string;
  endpoint: AnyEndpoint;
  /** `session`: bearer or cookie. `public`: no credentials (sign-in). `map-tile`: session, returns an image. `none`: meta. */
  auth: "session" | "public" | "map-tile" | "none";
  idempotent: boolean;
  etag: boolean;
  ifMatch: boolean;
  admin: boolean;
  allowEnrollment: boolean;
  webOnly: boolean;
  response?: { name: string; schema: z.ZodType };
}

export const OPENAPI_COMMAND = "npm run api:openapi";

function routeKey(endpoint: AnyEndpoint): string {
  return `${endpoint.method} ${endpoint.path}`;
}

function describeSchema(route: OpenApiRoute, schema: z.ZodType, io: "input" | "output", part: string): JsonSchema {
  let json: JsonSchema;
  try {
    json = z.toJSONSchema(schema, { io, unrepresentable: "throw" }) as JsonSchema;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${routeKey(route.endpoint)} (${route.operationId}): its ${part} has no JSON Schema form. ${reason}`
    );
  }
  delete json.$schema;
  if (JSON.stringify(json).includes('"$ref"') || "$defs" in json)
    throw new Error(`${routeKey(route.endpoint)} (${route.operationId}): its ${part} needs shared definitions.`);
  return json;
}

/** Responses are closed in the server check but open in the document: v1 grows by adding fields. */
function openObjects(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(openObjects);
  if (value === null || typeof value !== "object") return value;
  const result: JsonSchema = {};
  for (const [key, child] of Object.entries(value)) {
    if (key === "additionalProperties" && child === false) continue;
    result[key] = openObjects(child);
  }
  return result;
}

function openApiPath(path: string): string {
  return path.replace(/:(\w+)/g, "{$1}");
}

function properties(schema: JsonSchema): [string, JsonSchema, boolean][] {
  const required = (schema.required as string[] | undefined) ?? [];
  return Object.entries((schema.properties as Record<string, JsonSchema> | undefined) ?? {}).map(([name, child]) => [
    name,
    child,
    required.includes(name),
  ]);
}

const ERROR_REF = { $ref: "#/components/responses/Error" };

function buildOperation(route: OpenApiRoute, schemas: Record<string, JsonSchema>): JsonSchema {
  const { endpoint } = route;
  const parameters: JsonSchema[] = [];
  for (const [name, schema] of properties(describeSchema(route, endpoint.params, "input", "path parameters")))
    parameters.push({ name, in: "path", required: true, schema });

  let requestBody: JsonSchema | undefined;
  const body = describeSchema(route, endpoint.body, "input", endpoint.method === "GET" ? "query" : "body");
  if (endpoint.method === "GET") {
    for (const [name, schema, required] of properties(body)) parameters.push({ name, in: "query", required, schema });
  } else if (endpoint.multipart) {
    const fileProperties = {
      ...((body.properties as JsonSchema | undefined) ?? {}),
      file: { type: "string", format: "binary" },
    };
    const required = [...((body.required as string[] | undefined) ?? []), "file"];
    requestBody = {
      required: true,
      content: { "multipart/form-data": { schema: { ...body, type: "object", properties: fileProperties, required } } },
    };
  } else {
    requestBody = { required: true, content: { "application/json": { schema: body } } };
  }

  if (route.idempotent)
    parameters.push({
      name: "Idempotency-Key",
      in: "header",
      required: false,
      description: "Replays a retried request instead of running it twice.",
      schema: { type: "string", minLength: 1, maxLength: 255 },
    });
  if (route.auth === "session")
    parameters.push({
      name: "X-Arrivo-Client",
      in: "header",
      required: false,
      description: "Required as `web` with the session cookie; leave it out when sending a bearer token.",
      schema: { type: "string", enum: ["web"] },
    });
  if (route.auth === "public")
    parameters.push({
      name: "X-Arrivo-Client",
      in: "header",
      required: true,
      description: route.webOnly ? "Must be `web`; app clients are refused." : "Names the kind of client.",
      schema: { type: "string", enum: route.webOnly ? ["web"] : ["web", "app"] },
    });

  const responses: Record<string, JsonSchema> = {};
  const status = endpoint.status ?? 200;
  if (status === 200) {
    if (route.response) {
      const schema = openObjects(describeSchema(route, route.response.schema, "output", "response")) as JsonSchema;
      const existing = schemas[route.response.name];
      if (existing && JSON.stringify(existing) !== JSON.stringify(schema))
        throw new Error(`Two response schemas are both named ${route.response.name}.`);
      schemas[route.response.name] = schema;
      responses["200"] = {
        description: "Success.",
        content: { "application/json": { schema: { $ref: `#/components/schemas/${route.response.name}` } } },
      };
    } else if (route.auth === "map-tile") {
      responses["200"] = {
        description: "The map tile image.",
        content: { "image/*": { schema: { type: "string", format: "binary" } } },
      };
    } else {
      responses["200"] = { description: "Success. The body has no response schema yet." };
    }
  }
  if (status === 204 || endpoint.noContentWhenNull) responses["204"] = { description: "Success with no body." };
  if (route.etag) {
    responses["304"] = { description: "The `If-None-Match` ETag still matches." };
    if (responses["200"]) responses["200"].headers = { ETag: { schema: { type: "string" } } };
    parameters.push({
      name: "If-None-Match",
      in: "header",
      required: false,
      description: "An ETag from an earlier response; a match answers 304.",
      schema: { type: "string" },
    });
  }
  if (route.ifMatch) {
    parameters.push({
      name: "If-Match",
      in: "header",
      required: false,
      description:
        'The row `version` you read, as one strong entity-tag such as `"3"`. A different stored version answers 412 `version_mismatch` and writes nothing.',
      schema: { type: "string", pattern: '^"[1-9][0-9]*"$' },
    });
    responses["412"] = { $ref: "#/components/responses/Error" };
  }
  responses.default = ERROR_REF;

  const security =
    route.auth === "session" || route.auth === "map-tile" ? [{ bearerAuth: [] }, { sessionCookie: [] }] : [];
  return {
    operationId: route.operationId,
    ...(route.admin ? { description: "Admin only." } : {}),
    ...(parameters.length ? { parameters } : {}),
    ...(requestBody ? { requestBody } : {}),
    responses,
    security,
    ...(route.admin ? { "x-arrivo-admin": true } : {}),
    ...(route.allowEnrollment ? { "x-arrivo-allow-enrollment": true } : {}),
    ...(route.webOnly ? { "x-arrivo-web-only": true } : {}),
  };
}

/** The OpenAPI 3.1 document for the given routes. Pure: output depends only on the arguments. */
export function buildOpenApi(routes: OpenApiRoute[], errorEnvelope: { name: string; schema: z.ZodType }): JsonSchema {
  const schemas: Record<string, JsonSchema> = {};
  const paths: Record<string, Record<string, JsonSchema>> = {};
  const ordered = [...routes].sort((left, right) => routeKey(left.endpoint).localeCompare(routeKey(right.endpoint)));
  for (const route of ordered) {
    const path = openApiPath(route.endpoint.path);
    const methods = (paths[path] ??= {});
    const method = route.endpoint.method.toLowerCase();
    if (methods[method]) throw new Error(`${routeKey(route.endpoint)} is described twice.`);
    methods[method] = buildOperation(route, schemas);
  }
  const envelope = openObjects(
    describeSchema(
      {
        operationId: errorEnvelope.name,
        endpoint: { method: "GET", path: "(error envelope)" } as AnyEndpoint,
      } as OpenApiRoute,
      errorEnvelope.schema,
      "output",
      "error envelope"
    )
  ) as JsonSchema;
  schemas[errorEnvelope.name] = envelope;
  return {
    openapi: "3.1.0",
    info: {
      title: "Arrivo API",
      version: "1",
      description: `Generated by \`${OPENAPI_COMMAND}\`. Do not edit by hand.`,
    },
    paths: Object.fromEntries(Object.entries(paths).sort(([left], [right]) => left.localeCompare(right))),
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer" },
        sessionCookie: { type: "apiKey", in: "cookie", name: "arrivo_session" },
      },
      responses: {
        Error: {
          description: "The shared error envelope.",
          content: { "application/json": { schema: { $ref: `#/components/schemas/${errorEnvelope.name}` } } },
        },
      },
      schemas: Object.fromEntries(Object.entries(schemas).sort(([left], [right]) => left.localeCompare(right))),
    },
  };
}

/**
 * The endpoints that send a JSON body without a response schema that are not on the list, and listed ones that no
 * longer apply. A 204 answer and the map tile image have no JSON body to describe.
 */
export function pendingDrift(
  routes: OpenApiRoute[],
  pending: readonly string[]
): { unlisted: string[]; stale: string[] } {
  const actual = routes
    .filter((route) => !route.response && route.endpoint.status !== 204 && route.auth !== "map-tile")
    .map((route) => routeKey(route.endpoint));
  return {
    unlisted: actual.filter((key) => !pending.includes(key)).sort(),
    stale: pending.filter((key) => !actual.includes(key)).sort(),
  };
}
