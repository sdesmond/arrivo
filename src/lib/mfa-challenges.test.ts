// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { consumedMfaChallenges } = vi.hoisted(() => ({
  consumedMfaChallenges: { challengeId: "consumed.challenge_id", expiresAt: "consumed.expires_at" },
}));
vi.mock("@/db/schema", () => ({ consumedMfaChallenges }));

import { consumeMfaChallenge, isMfaChallengeConsumed } from "./mfa-challenges";

describe("isMfaChallengeConsumed", () => {
  const transactionReturning = (rows: unknown[]) => {
    const where = vi.fn().mockResolvedValue(rows);
    const from = vi.fn(() => ({ where }));
    const select = vi.fn(() => ({ from }));
    return { transaction: { select } as never, select, from, where };
  };

  it("is true when the challenge id has a row", async () => {
    const { transaction, from, where } = transactionReturning([{ challengeId: "challenge-1" }]);
    await expect(isMfaChallengeConsumed(transaction, "challenge-1")).resolves.toBe(true);
    expect(from).toHaveBeenCalledWith(consumedMfaChallenges);
    expect(where).toHaveBeenCalledOnce();
  });

  it("is false for an unseen challenge id", async () => {
    await expect(isMfaChallengeConsumed(transactionReturning([]).transaction, "challenge-2")).resolves.toBe(false);
  });
});

describe("consumeMfaChallenge", () => {
  it("stores only the id and the ticket's expiry", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    const insert = vi.fn(() => ({ values }));
    await consumeMfaChallenge({ insert } as never, "challenge-1", Date.UTC(2026, 11, 10, 12));
    expect(insert).toHaveBeenCalledWith(consumedMfaChallenges);
    expect(values).toHaveBeenCalledExactlyOnceWith({
      challengeId: "challenge-1",
      expiresAt: new Date(Date.UTC(2026, 11, 10, 12)),
    });
  });

  it("lets a duplicate id fail, so the sign-in rolls back", async () => {
    const values = vi.fn().mockRejectedValue(new Error("duplicate key"));
    await expect(consumeMfaChallenge({ insert: () => ({ values }) } as never, "challenge-1", 1)).rejects.toThrow(
      "duplicate key"
    );
  });
});
