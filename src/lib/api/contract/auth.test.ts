import { describe, expect, it } from "vitest";
import { completeMfaSession, createFirstAdmin, createSession, endSession } from "./auth";

const valid = { client: "web", username: "alice", password: "pw" };

describe("createSession", () => {
  it("posts to the session collection", () => {
    expect([createSession.method, createSession.path]).toEqual(["POST", "/api/v1/auth/session"]);
  });

  it.each([
    valid,
    { ...valid, keepSignedIn: true },
    { ...valid, username: "", password: "" },
    { ...valid, username: "a".repeat(500), password: "p".repeat(5000) },
  ])("leaves judging the credentials to the sign-in check %#", (body) => {
    expect(createSession.body.safeParse(body).success).toBe(true);
  });

  it.each([
    { ...valid, client: "ios" },
    { username: "alice", password: "pw" },
    { ...valid, password: 1 },
    { ...valid, keepSignedIn: "on" },
    { ...valid, mfaTicket: "forged" },
  ])("rejects %j", (body) => {
    expect(createSession.body.safeParse(body).success).toBe(false);
  });
});

describe("completeMfaSession", () => {
  const code = { client: "web", code: "123456" };

  it("posts to the session's mfa step and answers 204", () => {
    expect([completeMfaSession.method, completeMfaSession.path, completeMfaSession.status]).toEqual([
      "POST",
      "/api/v1/auth/session/mfa",
      204,
    ]);
  });

  it.each([code, { ...code, remember: true }, { ...code, code: "" }, { ...code, code: "9".repeat(5000) }])(
    "leaves judging the code to the sign-in check %#",
    (body) => {
      expect(completeMfaSession.body.safeParse(body).success).toBe(true);
    }
  );

  it.each([
    { ...code, client: "ios" },
    { code: "123456" },
    { client: "web" },
    { ...code, code: 123456 },
    { ...code, remember: "on" },
    { ...code, mfaTicket: "forged" },
  ])("rejects %j", (body) => {
    expect(completeMfaSession.body.safeParse(body).success).toBe(false);
  });
});

describe("endSession", () => {
  it("deletes the session and always answers with a body", () => {
    expect([endSession.method, endSession.path, endSession.status]).toEqual([
      "DELETE",
      "/api/v1/auth/session",
      undefined,
    ]);
  });

  it("takes an empty object only", () => {
    expect(endSession.body.safeParse({}).success).toBe(true);
    expect(endSession.body.safeParse({ client: "web" }).success).toBe(false);
  });
});

describe("createFirstAdmin", () => {
  const setup = { client: "web", username: "admin", name: "Admin", password: "pw", confirmPassword: "pw" };

  it("posts to the setup path and answers 204", () => {
    expect([createFirstAdmin.method, createFirstAdmin.path, createFirstAdmin.status]).toEqual([
      "POST",
      "/api/v1/setup",
      204,
    ]);
  });

  it.each([setup, { ...setup, username: "", name: "", password: "", confirmPassword: "" }])(
    "leaves judging every field to the service %#",
    (body) => {
      expect(createFirstAdmin.body.safeParse(body).success).toBe(true);
    }
  );

  it.each([
    { ...setup, client: "ios" },
    { client: "web", username: "admin", name: "Admin", password: "pw" },
    { ...setup, name: 1 },
    { ...setup, keepSignedIn: true },
  ])("rejects %j", (body) => {
    expect(createFirstAdmin.body.safeParse(body).success).toBe(false);
  });
});
