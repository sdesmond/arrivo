import { describe, expect, it } from "vitest";
import { createSession } from "./auth";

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
