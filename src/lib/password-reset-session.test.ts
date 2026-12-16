// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { validate, checkThrottle, reserveAttempt, refundAttempt, database } = vi.hoisted(() => ({
  validate: vi.fn(),
  checkThrottle: vi.fn(),
  reserveAttempt: vi.fn(),
  refundAttempt: vi.fn(),
  database: { transaction: vi.fn() },
}));
vi.mock("@/db", () => ({ db: database }));
vi.mock("@/lib/credential-authorizations", () => ({ validateCredentialAuthorization: validate }));
vi.mock("@/lib/auth-throttle", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth-throttle")>("@/lib/auth-throttle");
  return { ...actual, checkThrottle, reserveAttempt, refundAttempt };
});

import {
  PASSWORD_RESET_COOKIE,
  passwordResetLinkCookie,
  PASSWORD_RESET_COOKIE_PATH,
  resolvePasswordResetContext,
} from "./password-reset-session";

const NOW = new Date("2026-10-27T12:00:00Z");
const clock = () => NOW;
const TOKEN = "a".repeat(43);
const account = {
  userId: "user-1",
  username: "pending",
  purpose: "reset",
  expiresAt: "2026-10-28T12:00:00.000Z",
};
const headers = (init: Record<string, string> = {}) => new Headers({ "x-forwarded-for": "203.0.113.9", ...init });

describe("cookie helpers", () => {
  it("builds a limited cookie that never outlives the link", () => {
    const cookie = passwordResetLinkCookie.set(TOKEN, account.expiresAt, { https: false, now: NOW });
    expect(cookie).toContain(`${PASSWORD_RESET_COOKIE}=${TOKEN}`);
    expect(cookie).toContain("Max-Age=86400");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/api/v1/password-reset;");
    expect(PASSWORD_RESET_COOKIE_PATH).toBe("/api/v1/password-reset");
    expect(cookie).not.toContain("Secure");
  });

  it("marks the cookie Secure over HTTPS and clamps Max-Age to the remaining lifetime", () => {
    const cookie = passwordResetLinkCookie.set(TOKEN, "2026-10-27T12:00:30.900Z", { https: true, now: NOW });
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Max-Age=30");
  });

  it("expires immediately when the link is already past expiry", () => {
    expect(passwordResetLinkCookie.set(TOKEN, "2026-10-27T11:00:00Z", { https: false, now: NOW })).toContain(
      "Max-Age=0"
    );
  });

  it("clears the cookie with the same attributes", () => {
    const cookie = passwordResetLinkCookie.clear(true);
    expect(cookie).toContain(`${PASSWORD_RESET_COOKIE}=;`);
    expect(cookie).toContain("Max-Age=0");
    expect(cookie).toContain("Path=/api/v1/password-reset;");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
  });
});

describe("resolvePasswordResetContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    checkThrottle.mockResolvedValue({ locked: false });
    reserveAttempt.mockResolvedValue({ locked: false });
    refundAttempt.mockResolvedValue(undefined);
    validate.mockResolvedValue({ ok: true, account });
  });

  const reservedKeys = () =>
    reserveAttempt.mock.calls.map((call) => call[0].map((target: { key: string }) => target.key));

  it("is unavailable without a token and touches nothing", async () => {
    expect(await resolvePasswordResetContext(undefined, { headers: headers(), clock })).toEqual({
      status: "unavailable",
    });
    expect(validate).not.toHaveBeenCalled();
    expect(reserveAttempt).not.toHaveBeenCalled();
  });

  it("validates a reset-purpose token against the database, giving back the IP attempt for a page view", async () => {
    const result = await resolvePasswordResetContext(TOKEN, { headers: headers(), clock });
    expect(result).toEqual({ status: "ready", account });
    expect(validate).toHaveBeenCalledWith(database, { token: TOKEN, purpose: "reset" }, clock);
    expect(reservedKeys()).toEqual([["reset-ip:203.0.113.9"]]);
    expect(refundAttempt).toHaveBeenCalledWith([expect.objectContaining({ key: "reset-ip:203.0.113.9" })], NOW);
  });

  it("counts the IP attempt before validating, so parallel bad tokens can't all pass the check first", async () => {
    await resolvePasswordResetContext(TOKEN, { headers: headers(), clock });
    expect(reserveAttempt.mock.invocationCallOrder[0]).toBeLessThan(validate.mock.invocationCallOrder[0]);
  });

  it("refuses before validating when a parallel attempt spent the IP budget", async () => {
    reserveAttempt.mockResolvedValueOnce({ locked: true, retryAfterSeconds: 60 });
    expect(await resolvePasswordResetContext(TOKEN, { headers: headers(), clock })).toEqual({ status: "unavailable" });
    expect(validate).not.toHaveBeenCalled();
    expect(refundAttempt).not.toHaveBeenCalled();
  });

  it("keeps the IP attempt for an invalid token and shows the generic result", async () => {
    validate.mockResolvedValue({ ok: false, reason: "invalid" });
    expect(await resolvePasswordResetContext(TOKEN, { headers: headers(), clock })).toEqual({
      status: "unavailable",
    });
    expect(reservedKeys()).toEqual([["reset-ip:203.0.113.9"]]);
    expect(refundAttempt).not.toHaveBeenCalled();
  });

  it("skips IP accounting when no proxy header identifies the client", async () => {
    validate.mockResolvedValue({ ok: false, reason: "invalid" });
    await resolvePasswordResetContext(TOKEN, { headers: new Headers(), clock });
    expect(reserveAttempt).toHaveBeenCalledWith([], NOW);
  });

  it("gives back the IP attempt for a transient validation failure", async () => {
    validate.mockResolvedValue({ ok: false, reason: "retry" });
    expect(await resolvePasswordResetContext(TOKEN, { headers: headers(), clock })).toEqual({
      status: "unavailable",
    });
    expect(refundAttempt).toHaveBeenCalledWith([expect.objectContaining({ key: "reset-ip:203.0.113.9" })], NOW);
  });

  it("refuses an IP that is locked out before validating", async () => {
    checkThrottle.mockResolvedValueOnce({ locked: true, retryAfterSeconds: 60 });
    expect(await resolvePasswordResetContext(TOKEN, { headers: headers(), clock })).toEqual({
      status: "unavailable",
    });
    expect(validate).not.toHaveBeenCalled();
    expect(reserveAttempt).not.toHaveBeenCalled();
  });

  it("uses distinct budgets for each token and attempt type, reserved rather than checked then recorded", async () => {
    await resolvePasswordResetContext(TOKEN, { headers: headers(), clock, attempt: "exchange" });
    const exchangeKey = reservedKeys()[1][0];
    expect(exchangeKey).toMatch(/^reset-exchange:[a-f0-9]{64}$/);
    await resolvePasswordResetContext("b".repeat(43), { headers: headers(), clock, attempt: "exchange" });
    expect(reservedKeys()[3][0]).not.toBe(exchangeKey);
    await resolvePasswordResetContext(TOKEN, { headers: headers(), clock, attempt: "submit" });
    expect(reservedKeys()[5][0]).not.toBe(exchangeKey);
  });

  it("allows a page view after the exchange budget locks", async () => {
    reserveAttempt.mockImplementation(async (targets: { key: string }[]) =>
      targets.some((target) => target.key.startsWith("reset-exchange:"))
        ? { locked: true, retryAfterSeconds: 60 }
        : { locked: false }
    );
    expect(await resolvePasswordResetContext(TOKEN, { headers: headers(), clock })).toEqual({
      status: "ready",
      account,
    });
  });

  it("gives the same generic result once the link's budget is spent, even by parallel attempts", async () => {
    reserveAttempt
      .mockResolvedValueOnce({ locked: false })
      .mockResolvedValueOnce({ locked: true, retryAfterSeconds: 9 });
    expect(await resolvePasswordResetContext(TOKEN, { headers: headers(), clock, attempt: "exchange" })).toEqual({
      status: "unavailable",
    });
  });
});
