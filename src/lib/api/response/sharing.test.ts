// @vitest-environment node
import { expect, it } from "vitest";
import { dbCollabToType, dbInvitationToType } from "@/lib/db-mappers";
import type { collaborators, invitations } from "@/db/schema";
import {
  acceptInvitationResponse,
  declineInvitationResponse,
  invitableUsersResponse,
  inviteContributorResponse,
  resendInvitationResponse,
  shareDialogResponse,
  successStatusResponse,
} from "./sharing";

const uuid = (suffix: number) => `123e4567-e89b-42d3-a456-4266141740${String(suffix).padStart(2, "0")}`;
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));
const at = new Date("2026-08-02T10:00:00.000Z");

const collaboratorRow = {
  id: uuid(1),
  tripId: uuid(2),
  userId: uuid(3),
  name: "Ada",
  initials: "A",
  role: "manager",
  isCreator: true,
  tintBg: null,
  tintFg: null,
  addedAt: at,
} as unknown as typeof collaborators.$inferSelect;
const invitationRow = {
  id: uuid(4),
  tripId: uuid(2),
  role: "editor",
  status: "pending",
  expiresAt: at,
  invitedBy: uuid(3),
  createdAt: at,
  inviteeId: uuid(5),
  inviteeUsername: "grace",
} as unknown as typeof invitations.$inferSelect & { inviteeUsername: string };

it("matches the share dialog body, sparse and full", () => {
  expect(
    shareDialogResponse.schema.safeParse(
      wire({
        collaborators: [dbCollabToType(collaboratorRow)],
        currentCollaboratorId: null,
        invitations: [],
      })
    ).success
  ).toBe(true);
  expect(
    shareDialogResponse.schema.safeParse(
      wire({
        collaborators: [
          dbCollabToType({
            ...collaboratorRow,
            tintBg: "#fff",
            tintFg: "#000",
            username: "ada",
            image: "/a.webp",
          } as never),
        ],
        currentCollaboratorId: uuid(1),
        invitations: [
          dbInvitationToType(invitationRow),
          dbInvitationToType({ ...invitationRow, status: "declined", createdAt: null } as never),
        ],
      })
    ).success
  ).toBe(true);
});

it.each([
  [{ collaborators: [], currentCollaboratorId: null, invitations: [{ id: uuid(4) }] }],
  [{ collaborators: [], currentCollaboratorId: null, invitations: [], extra: 1 }],
  [
    {
      collaborators: [{ name: "Ada", initials: "A", role: "owner", id: uuid(1), isCreator: true }],
      currentCollaboratorId: null,
      invitations: [],
    },
  ],
])("rejects a bad share dialog body %j", (body) => {
  expect(shareDialogResponse.schema.safeParse(body).success).toBe(false);
});

it("rejects an invitation with an extra field", () => {
  const body = wire({
    collaborators: [],
    currentCollaboratorId: null,
    invitations: [{ ...dbInvitationToType(invitationRow), inviteeId: uuid(5) }],
  });
  expect(shareDialogResponse.schema.safeParse(body).success).toBe(false);
});

it("matches invitable users, empty and listed", () => {
  expect(invitableUsersResponse.schema.safeParse({ users: [], hasOtherUsers: false }).success).toBe(true);
  expect(
    invitableUsersResponse.schema.safeParse({ users: [{ id: uuid(1), username: "ada" }], hasOtherUsers: true }).success
  ).toBe(true);
  expect(invitableUsersResponse.schema.safeParse({ users: [], hasOtherUsers: true, extra: 1 }).success).toBe(false);
});

it.each([
  [{ status: "invited" }],
  [{ status: "resent" }],
  [{ status: "error", message: "No", errorCode: "no-account" }],
])("accepts the invite result %j", (body) => {
  expect(inviteContributorResponse.schema.safeParse(body).success).toBe(true);
});

it.each([
  [{ status: "invited", extra: 1 }],
  [{ status: "error", message: "No", errorCode: "bogus" }],
  [{ status: "error", message: "No" }],
])("rejects the invite result %j", (body) => {
  expect(inviteContributorResponse.schema.safeParse(body).success).toBe(false);
});

it("matches the status results", () => {
  expect(successStatusResponse.schema.safeParse({ status: "success" }).success).toBe(true);
  expect(successStatusResponse.schema.safeParse({ status: "done" }).success).toBe(false);
  expect(acceptInvitationResponse.schema.safeParse({ status: "accepted", tripId: uuid(2) }).success).toBe(true);
  expect(acceptInvitationResponse.schema.safeParse({ status: "accepted" }).success).toBe(false);
  expect(declineInvitationResponse.schema.safeParse({ status: "declined" }).success).toBe(true);
  expect(declineInvitationResponse.schema.safeParse({ status: "declined", tripId: uuid(2) }).success).toBe(false);
  expect(resendInvitationResponse.schema.safeParse({ status: "success", expiresAt: at.toISOString() }).success).toBe(
    true
  );
  expect(resendInvitationResponse.schema.safeParse({ status: "success" }).success).toBe(false);
});
