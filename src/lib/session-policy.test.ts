// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  SESSION_COOKIE,
  SHORT_SESSION_MS,
  carriesSessionCookie,
  isAppClientRequest,
  isShortSessionExpired,
  isTokenRevoked,
  readBearerToken,
} from "./session-policy";

const NOW = Date.UTC(2026, 9, 21, 12);
const CURRENT = { sessionVersion: 2, deviceActive: true };

it("names the database session cookie", () => {
  expect(SESSION_COOKIE).toBe("arrivo_session");
});

describe("isTokenRevoked", () => {
  it("keeps a current token", () => {
    expect(isTokenRevoked({ sessionVersion: 2, deviceId: "d1", keepSignedIn: true, signedInAt: 0 }, CURRENT, NOW)).toBe(
      false
    );
  });

  it("drops the token of a deleted user", () => {
    expect(isTokenRevoked({ sessionVersion: 0 }, undefined, NOW)).toBe(true);
  });

  it("drops a token issued before the last session-version bump", () => {
    expect(isTokenRevoked({ sessionVersion: 1 }, CURRENT, NOW)).toBe(true);
  });

  it("treats tokens without a version as version 0", () => {
    expect(isTokenRevoked({}, { sessionVersion: 0, deviceActive: false }, NOW)).toBe(false);
    expect(isTokenRevoked({}, CURRENT, NOW)).toBe(true);
  });

  it("drops a token whose browser was removed", () => {
    expect(isTokenRevoked({ sessionVersion: 2, deviceId: "d1" }, { ...CURRENT, deviceActive: false }, NOW)).toBe(true);
  });

  it("ignores the browser check for tokens from before browsers were tracked", () => {
    expect(isTokenRevoked({ sessionVersion: 2 }, { ...CURRENT, deviceActive: false }, NOW)).toBe(false);
  });

  it("ends a short session 12 hours after sign-in", () => {
    const token = { sessionVersion: 2, deviceId: "d1", keepSignedIn: false };
    expect(isTokenRevoked({ ...token, signedInAt: NOW - SHORT_SESSION_MS + 1000 }, CURRENT, NOW)).toBe(false);
    expect(isTokenRevoked({ ...token, signedInAt: NOW - SHORT_SESSION_MS - 1000 }, CURRENT, NOW)).toBe(true);
    expect(SHORT_SESSION_MS).toBe(12 * 60 * 60 * 1000);
  });

  it("never times out a kept session, or one from before the choice existed", () => {
    expect(isTokenRevoked({ sessionVersion: 2, keepSignedIn: true, signedInAt: 0 }, CURRENT, NOW)).toBe(false);
    expect(isTokenRevoked({ sessionVersion: 2, signedInAt: 0 }, CURRENT, NOW)).toBe(false);
    expect(isTokenRevoked({ sessionVersion: 2, keepSignedIn: false }, CURRENT, NOW)).toBe(false);
  });
});

// The proxy applies this one alone: it has no database, so it can't check versions or browsers.
describe("isShortSessionExpired", () => {
  it("ends an unticked session 12 hours after sign-in", () => {
    expect(isShortSessionExpired({ keepSignedIn: false, signedInAt: NOW - SHORT_SESSION_MS + 1000 }, NOW)).toBe(false);
    expect(isShortSessionExpired({ keepSignedIn: false, signedInAt: NOW - SHORT_SESSION_MS - 1000 }, NOW)).toBe(true);
  });

  it("never ends a kept session, or one from before the choice existed", () => {
    expect(isShortSessionExpired({ keepSignedIn: true, signedInAt: 0 }, NOW)).toBe(false);
    expect(isShortSessionExpired({ signedInAt: 0 }, NOW)).toBe(false);
    expect(isShortSessionExpired({ keepSignedIn: false }, NOW)).toBe(false);
  });

  it("ignores session version and browser, which need the database", () => {
    expect(isShortSessionExpired({ sessionVersion: 99, deviceId: "gone" }, NOW)).toBe(false);
  });
});

describe("readBearerToken", () => {
  it.each([
    ["Bearer abc_DEF-1", "abc_DEF-1"],
    ["bearer abc", "abc"],
    ["  Bearer   abc ", "abc"],
  ])("reads the token of %j", (value, token) => {
    expect(readBearerToken(new Headers({ authorization: value }))).toBe(token);
  });

  it.each([[undefined], ["Basic abc"], ["Bearer"], ["Bearer "], ["Bearer a b"], ["abc"]])(
    "finds no token in %j",
    (value) => {
      expect(readBearerToken(new Headers(value === undefined ? {} : { authorization: value }))).toBeUndefined();
    }
  );
});

describe("carriesSessionCookie", () => {
  it.each([
    ["arrivo_session=token"],
    ["a=b; arrivo_session=token"],
    ["authjs.session-token=x"],
    ["__Secure-authjs.session-token.1=x"],
  ])("sees a session in %j", (cookie) => {
    expect(carriesSessionCookie(new Headers({ cookie }))).toBe(true);
  });

  it.each([[undefined], ["arrivo_session="], ["arrivo_device=x; authjs.csrf-token=y"], ["xarrivo_session=a"]])(
    "sees none in %j",
    (cookie) => {
      expect(carriesSessionCookie(new Headers(cookie === undefined ? {} : { cookie }))).toBe(false);
    }
  );
});

it("recognizes the app client header exactly", () => {
  expect(isAppClientRequest(new Headers({ "x-arrivo-client": "app" }))).toBe(true);
  expect(isAppClientRequest(new Headers({ "x-arrivo-client": "web" }))).toBe(false);
  expect(isAppClientRequest(new Headers())).toBe(false);
});
