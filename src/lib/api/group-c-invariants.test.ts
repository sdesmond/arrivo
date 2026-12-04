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

const ENROLLMENT_ROUTES = ["/src/app/api/v1/me/mfa/confirm/route.ts", "/src/app/api/v1/me/mfa/route.ts"];

describe("enrollment allowlist", () => {
  it("finds the API routes it is guarding", () => {
    expect(Object.keys(apiRoutes).length).toBeGreaterThan(50);
    for (const path of ENROLLMENT_ROUTES) expect(apiRoutes).toHaveProperty([path]);
  });

  it("lets an enrollment-only session reach only MFA setup and its confirmation", () => {
    const allowed = Object.entries(apiRoutes)
      .filter(([, source]) => /allowEnrollment:\s*true/.test(source as string))
      .map(([path]) => path)
      .sort();
    expect(allowed).toEqual(ENROLLMENT_ROUTES);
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
    expect(apiRoutes[path] as string).not.toMatch(/allowEnrollment:/);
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
