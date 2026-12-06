// @vitest-environment node
import { describe, expect, it } from "vitest";
import { CollaboratorRole } from "@/data/types";
import { compareText, pickSuccessor, UUID_PATTERN } from "./account-deletion-core";

const uuid = (suffix: string) => `00000000-0000-4000-8000-${suffix.padStart(12, "0")}`;
const TARGET_ID = uuid("b1");
const BO_ID = uuid("c1");
const ADA_ID = uuid("c2");

function member(userId: string | null, role: string, addedAt: string | null) {
  return { userId, role, addedAt: addedAt ? new Date(addedAt) : null };
}

describe("pickSuccessor", () => {
  const manager = (userId: string, addedAt: string | null) => member(userId, CollaboratorRole.Manager, addedAt);
  const editor = (userId: string, addedAt: string | null) => member(userId, CollaboratorRole.Editor, addedAt);

  it.each([
    [
      "a manager over an earlier editor",
      [editor(BO_ID, "2026-01-01T00:00:00.000Z"), manager(ADA_ID, "2026-05-01T00:00:00.000Z")],
      ADA_ID,
    ],
    [
      "the earliest added within a tier",
      [editor(ADA_ID, "2026-03-01T00:00:00.000Z"), editor(BO_ID, "2026-02-01T00:00:00.000Z")],
      BO_ID,
    ],
    [
      "the lower user ID on identical timestamps",
      [manager(ADA_ID, "2026-02-01T00:00:00.000Z"), manager(BO_ID, "2026-02-01T00:00:00.000Z")],
      BO_ID,
    ],
    ["a dated member over an undated one", [manager(BO_ID, null), manager(ADA_ID, "2026-02-01T00:00:00.000Z")], ADA_ID],
  ])("picks %s", (_label, members, expected) => {
    expect(pickSuccessor(members, TARGET_ID)).toBe(expected);
  });

  it("ignores the departing user, viewers and seats without an account", () => {
    const members = [
      manager(TARGET_ID, "2026-01-01T00:00:00.000Z"),
      member(BO_ID, CollaboratorRole.Viewer, "2026-01-02T00:00:00.000Z"),
      member(null, CollaboratorRole.Manager, "2026-01-03T00:00:00.000Z"),
    ];
    expect(pickSuccessor(members, TARGET_ID)).toBeNull();
  });
});

describe("compareText", () => {
  it("orders by code unit, not locale, and treats equal strings as equal", () => {
    expect(compareText("B", "a")).toBe(-1);
    expect(compareText("b", "a")).toBe(1);
    expect(compareText("same", "same")).toBe(0);
  });
});

describe("UUID_PATTERN", () => {
  it("accepts a UUID in either case and refuses anything else", () => {
    expect(UUID_PATTERN.test(BO_ID)).toBe(true);
    expect(UUID_PATTERN.test(BO_ID.toUpperCase())).toBe(true);
    expect(UUID_PATTERN.test(`${BO_ID}0`)).toBe(false);
    expect(UUID_PATTERN.test("user-1")).toBe(false);
  });
});
