import { describe, expect, it } from "vitest";

// Unit-layer half of "every /api/v1/admin route refuses a non-admin". It reads sources rather than mocking the routes,
// so an admin endpoint added to the contract without `admin: true` (or without a route file) fails here and is named.
const adminRoutes = import.meta.glob("/src/app/api/v1/admin/**/route.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});
const contracts = import.meta.glob(["/src/lib/api/contract/*.ts", "!/src/lib/api/contract/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const adminPageSources = import.meta.glob(["/src/app/*/admin/**/*.{ts,tsx}", "!/src/app/*/admin/**/*.test.{ts,tsx}"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const ADMIN_PREFIX = "/api/v1/admin";
const HANDLER = /export const (GET|POST|PUT|PATCH|DELETE)\s*=\s*apiRoute\(/g;
const ENDPOINT = /method:\s*"([A-Z]+)",\s*path:\s*"([^"]+)"/g;

/** Source with comments removed, so a comment that says `admin: true` neither counts nor hides a missing option. */
function code(source: unknown): string {
  return (source as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** `/api/v1/admin/users/:id/role` → `/src/app/api/v1/admin/users/[id]/role/route.ts`. */
function routeFileFor(path: string): string {
  return `/src/app${path.replace(/:([A-Za-z]+)/g, "[$1]")}/route.ts`;
}

/** Every `METHOD path` the contract declares under /api/v1/admin. */
function adminEndpoints(): { method: string; path: string }[] {
  const found: { method: string; path: string }[] = [];
  for (const source of Object.values(contracts))
    for (const match of code(source).matchAll(ENDPOINT))
      if (match[2].startsWith(`${ADMIN_PREFIX}/`)) found.push({ method: match[1], path: match[2] });
  return found;
}

/** Each exported handler in a route file with the source that follows it up to the next handler. */
function handlers(source: string): { method: string; body: string }[] {
  const text = code(source);
  const starts = [...text.matchAll(HANDLER)];
  return starts.map((match, index) => ({
    method: match[1],
    body: text.slice(match.index, starts[index + 1]?.index ?? text.length),
  }));
}

describe("admin route guard invariant", () => {
  it("finds the routes and endpoints it is guarding", () => {
    expect(Object.keys(adminRoutes).length).toBeGreaterThanOrEqual(13);
    expect(adminEndpoints().length).toBeGreaterThanOrEqual(16);
  });

  it("has a route file serving every admin endpoint the contract declares", () => {
    const missing = adminEndpoints()
      .filter(({ path }) => !(routeFileFor(path) in adminRoutes))
      .map(({ method, path }) => `${method} ${path}`);
    expect(missing).toEqual([]);
  });

  it("serves every contract method of an admin path and no undeclared one", () => {
    const declared = adminEndpoints().map(({ method, path }) => `${method} ${routeFileFor(path)}`);
    const served = Object.entries(adminRoutes).flatMap(([file, source]) =>
      handlers(source as string).map(({ method }) => `${method} ${file}`)
    );
    expect(served.sort()).toEqual(declared.sort());
  });

  it("passes `admin: true` to every handler in every route under /api/v1/admin", () => {
    const unguarded = Object.entries(adminRoutes).flatMap(([file, source]) => {
      const list = handlers(source as string);
      const bare = list.filter(({ body }) => !/\badmin:\s*true\b/.test(body)).map(({ method }) => `${method} ${file}`);
      return list.length === 0 ? [`(no apiRoute handler) ${file}`] : bare;
    });
    expect(unguarded).toEqual([]);
  });

  it("does not count a comment as the guard, and reads each handler on its own", () => {
    const source = [
      "// { admin: true }",
      "export const GET = apiRoute(a, b, { admin: true });",
      "/* admin: true */ export const PUT = apiRoute(a, b);",
    ].join("\n");
    expect(handlers(source).map(({ method, body }) => [method, /\badmin:\s*true\b/.test(body)])).toEqual([
      ["GET", true],
      ["PUT", false],
    ]);
  });

  it("maps a contract path with parameters to its route file", () => {
    expect(routeFileFor("/api/v1/admin/users/:id/role")).toBe("/src/app/api/v1/admin/users/[id]/role/route.ts");
    expect(routeFileFor("/api/v1/admin/overview/:metric")).toBe("/src/app/api/v1/admin/overview/[metric]/route.ts");
  });
});

describe("no server action behind the admin pages", () => {
  it("has no actions file and no `use server` under the admin app directory", () => {
    expect(Object.keys(adminPageSources).length).toBeGreaterThan(0);
    const withActions = Object.entries(adminPageSources)
      .filter(([path, source]) => /actions\.tsx?$/.test(path) || /["']use server["']/.test(source as string))
      .map(([path]) => path);
    expect(withActions).toEqual([]);
  });
});
