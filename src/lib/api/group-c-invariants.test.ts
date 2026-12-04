import { describe, expect, it } from "vitest";

// Cross-route guards for the signed-in account security flows. They read sources rather than mocking the routes, so a
// route added or changed later cannot widen what an enrollment-only session reaches without this test noticing.
const apiRoutes = import.meta.glob("/src/app/api/v1/**/route.ts", { query: "?raw", import: "default", eager: true });
const profileSources = import.meta.glob("/src/app/*/profile/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});
const enrollmentSources = import.meta.glob("/src/app/mfa-enrollment/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

// Every non-test source outside the two modules that define the option, so a helper that forwards it is caught too.
const appSources = import.meta.glob(["/src/**/*.{ts,tsx}", "!/src/**/*.test.{ts,tsx}"], {
  query: "?raw",
  import: "default",
  eager: true,
});
const ENROLLMENT_OPTION_OWNERS = ["/src/lib/api/auth.ts", "/src/lib/api/route.ts"];

const ENROLLMENT_ROUTES = ["/src/app/api/v1/me/mfa/confirm/route.ts", "/src/app/api/v1/me/mfa/route.ts"];

/** Source with comments removed, so a comment that names the option neither counts nor hides a real use. */
function code(source: unknown): string {
  return (source as string).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Any mention of the option in code: `allowEnrollment: true`, the `{ allowEnrollment }` shorthand, a computed value. */
const MENTIONS_OPTION = /\ballowEnrollment\b/;

describe("enrollment allowlist", () => {
  it("finds the API routes it is guarding", () => {
    expect(Object.keys(apiRoutes).length).toBeGreaterThan(50);
    for (const path of ENROLLMENT_ROUTES) expect(apiRoutes).toHaveProperty([path]);
  });

  it("lets an enrollment-only session reach only MFA setup and its confirmation", () => {
    const mentioning = Object.entries(apiRoutes)
      .filter(([, source]) => MENTIONS_OPTION.test(code(source)))
      .map(([path]) => path)
      .sort();
    expect(mentioning).toEqual(ENROLLMENT_ROUTES);
    for (const path of ENROLLMENT_ROUTES) expect(code(apiRoutes[path])).toMatch(/allowEnrollment:\s*true\b/);
  });

  it("keeps the option out of every other module, so nothing forwards it to a route", () => {
    expect(Object.keys(appSources).length).toBeGreaterThan(100);
    const mentioning = Object.entries(appSources)
      .filter(([path]) => !ENROLLMENT_ROUTES.includes(path) && !ENROLLMENT_OPTION_OWNERS.includes(path))
      .filter(([, source]) => MENTIONS_OPTION.test(code(source)))
      .map(([path]) => path);
    expect(mentioning).toEqual([]);
  });

  it("ignores the option when only a comment names it", () => {
    expect(MENTIONS_OPTION.test(code("// `allowEnrollment` stays off\n/* allowEnrollment */ apiRoute(a, b);"))).toBe(
      false
    );
    expect(MENTIONS_OPTION.test(code("const url = 'https://x'; apiRoute(a, b, { allowEnrollment });"))).toBe(true);
  });

  it.each([
    "/src/app/api/v1/me/sessions/route.ts",
    "/src/app/api/v1/me/devices/[id]/route.ts",
    "/src/app/api/v1/me/password/route.ts",
    "/src/app/api/v1/me/delete/route.ts",
    "/src/app/api/v1/me/mfa/recovery-codes/route.ts",
    "/src/app/api/v1/me/mfa/disable/route.ts",
  ])("keeps %s behind a completed session", (path) => {
    expect(apiRoutes).toHaveProperty([path]);
    expect(code(apiRoutes[path])).not.toMatch(MENTIONS_OPTION);
  });
});

describe("no legacy server actions behind group C pages", () => {
  it.each([
    ["the profile page", profileSources],
    ["the MFA enrollment page", enrollmentSources],
  ])("has no server action under %s", (_label, sources) => {
    expect(Object.keys(sources).length).toBeGreaterThan(0);
    const withActions = Object.entries(sources)
      .filter(([path, source]) => /actions\.tsx?$/.test(path) || /["']use server["']/.test(source as string))
      .map(([path]) => path);
    expect(withActions).toEqual([]);
  });
});
