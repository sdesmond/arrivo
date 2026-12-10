// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  SESSION_COOKIE,
  SHORT_SESSION_MS,
  carriesSessionCookie,
  isAppClientRequest,
  readBearerToken,
} from "./session-policy";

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
  it.each([["arrivo_session=token"], ["a=b; arrivo_session=token"]])("sees a session in %j", (cookie) => {
    expect(carriesSessionCookie(new Headers({ cookie }))).toBe(true);
  });

  it.each([
    [undefined],
    ["authjs.session-token=x"],
    ["__Secure-authjs.session-token.1=x"],
    ["arrivo_session="],
    ["arrivo_device=x; authjs.csrf-token=y"],
    ["xarrivo_session=a"],
  ])("sees none in %j", (cookie) => {
    expect(carriesSessionCookie(new Headers(cookie === undefined ? {} : { cookie }))).toBe(false);
  });
});

it("recognizes the app client header exactly", () => {
  expect(isAppClientRequest(new Headers({ "x-arrivo-client": "app" }))).toBe(true);
  expect(isAppClientRequest(new Headers({ "x-arrivo-client": "web" }))).toBe(false);
  expect(isAppClientRequest(new Headers())).toBe(false);
});

it("keeps short database sessions at 12 hours", () => {
  expect(SHORT_SESSION_MS).toBe(12 * 60 * 60 * 1000);
});
