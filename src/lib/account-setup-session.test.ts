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
  ACCOUNT_SETUP_COOKIE,
  accountSetupCookie,
  clearedAccountSetupCookie,
  ACCOUNT_SETUP_COOKIE_PATH,
  resolveAccountSetupContext,
} from "./account-setup-session";

const NOW = new Date("2026-10-27T12:00:00Z");
const clock = () => NOW;
const TOKEN = "a".repeat(43);
const account = {
  userId: "user-1",
  username: "pending",
  purpose: "setup",
  expiresAt: "2026-10-28T12:00:00.000Z",
};
const headers = (init: Record<string, string> = {}) => new Headers({ "x-forwarded-for": "203.0.113.9", ...init });

describe("cookie helpers", () => {
  it("builds a limited cookie that never outlives the link", () => {
    const cookie = accountSetupCookie(TOKEN, account.expiresAt, { https: false, now: NOW });
    expect(cookie).toContain(`${ACCOUNT_SETUP_COOKIE}=${TOKEN}`);
    expect(cookie).toContain("Max-Age=86400");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/api/v1/account-setup;");
    expect(ACCOUNT_SETUP_COOKIE_PATH).toBe("/api/v1/account-setup");
    expect(cookie).not.toContain("Secure");
  });

  it("marks the cookie Secure over HTTPS and clamps Max-Age to the remaining lifetime", () => {
    const cookie = accountSetupCookie(TOKEN, "2026-10-27T12:00:30.900Z", { https: true, now: NOW });
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Max-Age=30");
  });

  it("expires immediately when the link is already past expiry", () => {
    expect(accountSetupCookie(TOKEN, "2026-10-27T11:00:00Z", { https: false, now: NOW })).toContain("Max-Age=0");
  });

  it("clears the cookie with the same attributes", () => {
    const cookie = clearedAccountSetupCookie(true);
    expect(cookie).toContain(`${ACCOUNT_SETUP_COOKIE}=;`);
    expect(cookie).toContain("Max-Age=0");
    expect(cookie).toContain("Path=/api/v1/account-setup;");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
  });
});

describe("resolveAccountSetupContext", () => {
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
    expect(await resolveAccountSetupContext(undefined, { headers: headers(), clock })).toEqual({
      status: "unavailable",
    });
    expect(validate).not.toHaveBeenCalled();
    expect(reserveAttempt).not.toHaveBeenCalled();
  });

  it("validates a setup-purpose token against the database, giving back the IP attempt for a page view", async () => {
    const result = await resolveAccountSetupContext(TOKEN, { headers: headers(), clock });
    expect(result).toEqual({ status: "ready", account });
    expect(validate).toHaveBeenCalledWith(database, { token: TOKEN, purpose: "setup" }, clock);
    expect(reservedKeys()).toEqual([["setup-ip:203.0.113.9"]]);
    expect(refundAttempt).toHaveBeenCalledWith([expect.objectContaining({ key: "setup-ip:203.0.113.9" })], NOW);
  });

  it("counts the IP attempt before validating, so parallel bad tokens can't all pass the check first", async () => {
    await resolveAccountSetupContext(TOKEN, { headers: headers(), clock });
    expect(reserveAttempt.mock.invocationCallOrder[0]).toBeLessThan(validate.mock.invocationCallOrder[0]);
  });

  it("refuses before validating when a parallel attempt spent the IP budget", async () => {
    reserveAttempt.mockResolvedValueOnce({ locked: true, retryAfterSeconds: 60 });
    expect(await resolveAccountSetupContext(TOKEN, { headers: headers(), clock })).toEqual({ status: "unavailable" });
    expect(validate).not.toHaveBeenCalled();
    expect(refundAttempt).not.toHaveBeenCalled();
  });

  it("keeps the IP attempt for an invalid token and shows the generic result", async () => {
    validate.mockResolvedValue({ ok: false, reason: "invalid" });
    expect(await resolveAccountSetupContext(TOKEN, { headers: headers(), clock })).toEqual({
      status: "unavailable",
    });
    expect(reservedKeys()).toEqual([["setup-ip:203.0.113.9"]]);
    expect(refundAttempt).not.toHaveBeenCalled();
  });

  it("skips IP accounting when no proxy header identifies the client", async () => {
    validate.mockResolvedValue({ ok: false, reason: "invalid" });
    await resolveAccountSetupContext(TOKEN, { headers: new Headers(), clock });
    expect(reserveAttempt).toHaveBeenCalledWith([], NOW);
  });

  it("gives back the IP attempt for a transient validation failure", async () => {
    validate.mockResolvedValue({ ok: false, reason: "retry" });
    expect(await resolveAccountSetupContext(TOKEN, { headers: headers(), clock })).toEqual({
      status: "unavailable",
    });
    expect(refundAttempt).toHaveBeenCalledWith([expect.objectContaining({ key: "setup-ip:203.0.113.9" })], NOW);
  });

  it("refuses an IP that is locked out before validating", async () => {
    checkThrottle.mockResolvedValueOnce({ locked: true, retryAfterSeconds: 60 });
    expect(await resolveAccountSetupContext(TOKEN, { headers: headers(), clock })).toEqual({
      status: "unavailable",
    });
    expect(validate).not.toHaveBeenCalled();
    expect(reserveAttempt).not.toHaveBeenCalled();
  });

  it("reserves a valid exchange against the account rather than checking then recording it", async () => {
    await resolveAccountSetupContext(TOKEN, { headers: headers(), clock, countAttempt: true });
    expect(reservedKeys()).toEqual([["setup-ip:203.0.113.9"], ["setup:user-1"]]);
  });

  it("checks the account budget for a page view without spending it", async () => {
    await resolveAccountSetupContext(TOKEN, { headers: headers(), clock });
    expect(checkThrottle).toHaveBeenLastCalledWith([expect.objectContaining({ key: "setup:user-1" })], NOW);
    expect(reservedKeys()).toEqual([["setup-ip:203.0.113.9"]]);
  });

  it("gives the same generic result for a locked account on a page view", async () => {
    checkThrottle
      .mockResolvedValueOnce({ locked: false })
      .mockResolvedValueOnce({ locked: true, retryAfterSeconds: 9 });
    expect(await resolveAccountSetupContext(TOKEN, { headers: headers(), clock })).toEqual({ status: "unavailable" });
  });

  it("gives the same generic result once the account's budget is spent, even by parallel exchanges", async () => {
    reserveAttempt
      .mockResolvedValueOnce({ locked: false })
      .mockResolvedValueOnce({ locked: true, retryAfterSeconds: 9 });
    expect(await resolveAccountSetupContext(TOKEN, { headers: headers(), clock, countAttempt: true })).toEqual({
      status: "unavailable",
    });
  });
});
