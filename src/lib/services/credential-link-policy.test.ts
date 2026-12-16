// @vitest-environment node
import { expect, it, vi } from "vitest";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { db } from "@/db";
import { PASSWORD_POLICY_UNAVAILABLE_ERROR } from "@/lib/password-policy";
import { readPasswordPolicy } from "@/lib/password-policy-store";
import { loadCredentialLinkPolicy } from "./credential-link-policy";

vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/lib/password-policy-store", () => ({ readPasswordPolicy: vi.fn() }));

it("returns the policy read from the database", async () => {
  const storedPolicy = { ...DEFAULT_PASSWORD_POLICY, minLength: 12 };
  vi.mocked(readPasswordPolicy).mockResolvedValueOnce(storedPolicy);
  await expect(loadCredentialLinkPolicy()).resolves.toBe(storedPolicy);
  expect(readPasswordPolicy).toHaveBeenCalledWith(db);
});

it("maps a failed policy read to the credential-link 503", async () => {
  vi.mocked(readPasswordPolicy).mockRejectedValueOnce(new Error("db down"));
  await expect(loadCredentialLinkPolicy()).rejects.toMatchObject({
    status: 503,
    code: "password_policy_unavailable",
    message: PASSWORD_POLICY_UNAVAILABLE_ERROR,
  });
});
