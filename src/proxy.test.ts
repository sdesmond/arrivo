// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import proxy, { config } from "./proxy";

vi.unmock("next/server");

function request(path: string, headers: Record<string, string> = {}) {
  return proxy(
    new NextRequest(`http://localhost:4850${path}`, {
      headers: { host: "arrivo.test:4850", ...headers },
    })
  );
}

describe("proxy", () => {
  beforeEach(() => {
    vi.stubEnv("NEXTAUTH_URL", "");
    vi.stubEnv("AUTH_URL", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    "",
    "arrivo_session=",
    "authjs.session-token=legacy",
    "__Secure-authjs.session-token.0=legacy",
    "arrivo_account_setup=token",
  ])("redirects a protected page without an Arrivo session (%j)", (cookie) => {
    expect(request("/trips", { cookie }).headers.get("location")).toBe("http://arrivo.test:4850/sign-in");
  });

  it("lets an Arrivo session reach the page for validation", () => {
    expect(request("/trips", { cookie: "arrivo_session=token" }).headers.get("location")).toBeNull();
  });

  it("prefers the configured browser origin", () => {
    vi.stubEnv("AUTH_URL", "https://configured.example");
    expect(request("/trips", { "x-forwarded-host": "other.example" }).headers.get("location")).toBe(
      "https://configured.example/sign-in"
    );
  });

  it("uses the forwarded browser origin without a configured origin", () => {
    const response = request("/trips", { "x-forwarded-host": "arrivo.example", "x-forwarded-proto": "https" });
    expect(response.headers.get("location")).toBe("https://arrivo.example/sign-in");
  });

  it.each([
    "/account-setup",
    "/account-setup/open",
    "/account-reset",
    "/account-reset/open",
    "/account-recovery",
    "/account-recovery/open",
  ])("keeps %s public with link privacy headers", (path) => {
    const response = request(path);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it.each([
    "/sign-in",
    "/setup",
    "/sign-up",
    "/api/health",
    "/api/v1",
    "/api/v1/trips/id",
    "/api/storage/x.jpg",
    "/api/storage/trip-documents/trip-1/uuid.pdf",
    "/api/users/me/events",
    "/api/trips/trip-1/events",
    "/_next/webpack-hmr",
    "/favicon.svg",
    "/icon.svg",
  ])("leaves %s public", (path) => expect(request(path).headers.get("location")).toBeNull());

  it.each([
    "/api/v10/items",
    "/api/storagex",
    "/api/storagex/x.jpg",
    "/api/users/me/eventsx",
    "/api/users/other/events",
    "/api/trips/id/events/x",
    "/api/trips/id/eventsx",
    "/api/trips//events",
    "/api/trips/a/b/events",
    "/api/trips/id",
    "/setup-link",
    "/account-recoveryx",
    "/sign-in-old",
  ])("keeps %s protected", (path) =>
    expect(request(path, { authorization: "Bearer app-token" }).headers.get("location")).toContain("/sign-in")
  );

  it("skips static assets entirely", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test("/trips")).toBe(true);
    expect(matcher.test("/_next/static/chunk.js")).toBe(false);
    expect(matcher.test("/_next/image")).toBe(false);
    expect(matcher.test("/favicon.ico")).toBe(false);
  });
});
