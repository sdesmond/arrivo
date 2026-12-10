import { describe, expect, it } from "vitest";
import { credentialLinkCookie } from "./credential-link-cookie";

const NOW = new Date("2026-10-27T12:00:00Z");
const cookie = credentialLinkCookie("arrivo_test_link", "/api/v1/test-link");

describe("credentialLinkCookie", () => {
  it("exposes its name and path", () => {
    expect([cookie.name, cookie.path]).toEqual(["arrivo_test_link", "/api/v1/test-link"]);
  });

  it("sets a limited cookie that lasts as long as the link", () => {
    const value = cookie.set("tok", "2026-10-28T12:00:00.000Z", { https: false, now: NOW });
    expect(value).toBe("arrivo_test_link=tok; Path=/api/v1/test-link; Max-Age=86400; HttpOnly; SameSite=Lax");
  });

  it("marks the cookie Secure over HTTPS and floors Max-Age to whole seconds", () => {
    const value = cookie.set("tok", "2026-10-27T12:00:30.900Z", { https: true, now: NOW });
    expect(value).toContain("Max-Age=30;");
    expect(value).toContain("; Secure");
  });

  it("expires at once for a link already past its expiry", () => {
    expect(cookie.set("tok", "2026-10-27T11:00:00Z", { https: false, now: NOW })).toContain("Max-Age=0");
  });

  it("defaults the clock to now", () => {
    const value = cookie.set("tok", new Date(Date.now() + 3_600_000).toISOString(), { https: false });
    expect(Number(/Max-Age=(\d+)/.exec(value)![1])).toBeLessThanOrEqual(3600);
  });

  it("clears with the attributes it was set with", () => {
    expect(cookie.clear(true)).toBe(
      "arrivo_test_link=; Path=/api/v1/test-link; Max-Age=0; HttpOnly; SameSite=Lax; Secure"
    );
    expect(cookie.clear(false)).not.toContain("Secure");
  });

  it("offers the same clearing as cookie-jar options", () => {
    expect(cookie.clearOptions(true)).toEqual({
      path: "/api/v1/test-link",
      maxAge: 0,
      httpOnly: true,
      sameSite: "lax",
      secure: true,
    });
  });
});
