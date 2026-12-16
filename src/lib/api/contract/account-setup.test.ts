import { describe, expect, it } from "vitest";
import { completeAccountSetup, getAccountSetup } from "./account-setup";

describe("getAccountSetup", () => {
  it("reads the setup status from the account-setup collection", () => {
    expect([getAccountSetup.method, getAccountSetup.path]).toEqual(["GET", "/api/v1/account-setup"]);
  });

  it("takes no query fields", () => {
    expect(getAccountSetup.body.safeParse({}).success).toBe(true);
    expect(getAccountSetup.body.safeParse({ token: "x" }).success).toBe(false);
  });
});

describe("completeAccountSetup", () => {
  const valid = { client: "web", name: "Alex", password: "pw", confirmPassword: "pw" };

  it("posts to the complete step and answers 200", () => {
    expect([completeAccountSetup.method, completeAccountSetup.path, completeAccountSetup.status]).toEqual([
      "POST",
      "/api/v1/account-setup/complete",
      undefined,
    ]);
  });

  it.each([valid, { ...valid, name: "", password: "", confirmPassword: "" }, { ...valid, name: "n".repeat(500) }])(
    "leaves judging the fields to the service %#",
    (body) => {
      expect(completeAccountSetup.body.safeParse(body).success).toBe(true);
    }
  );

  it.each([
    { ...valid, client: "ios" },
    { name: "Alex", password: "pw", confirmPassword: "pw" },
    { ...valid, password: 1 },
    { ...valid, token: "forged" },
    { ...valid, username: "someone-else" },
  ])("rejects %j", (body) => {
    expect(completeAccountSetup.body.safeParse(body).success).toBe(false);
  });
});
