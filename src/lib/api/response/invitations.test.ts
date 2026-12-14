// @vitest-environment node
import { expect, it } from "vitest";
import { myInvitationsResponse } from "./invitations";

const invitation = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  tripId: "123e4567-e89b-42d3-a456-426614174001",
  tripName: "Rome",
  inviterName: "Ada",
  inviterUsername: "ada",
  role: "editor",
  expiresAt: "2026-08-02T19:00:00.000Z",
};

it("matches the invitations body, empty and full", () => {
  expect(myInvitationsResponse.schema.safeParse({ invitations: [] }).success).toBe(true);
  expect(myInvitationsResponse.schema.safeParse({ invitations: [invitation] }).success).toBe(true);
});

it.each([
  [{ invitations: [{ ...invitation, inviteeId: "x" }] }],
  [{ invitations: [{ ...invitation, role: "owner" }] }],
  [{ invitations: [{ ...invitation, expiresAt: "soon" }] }],
  [{ invitations: [], extra: true }],
])("rejects %j", (body) => {
  expect(myInvitationsResponse.schema.safeParse(body).success).toBe(false);
});
