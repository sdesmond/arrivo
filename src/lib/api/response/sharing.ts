import "server-only";
import { z } from "zod";
import type {
  AcceptInvitationResult,
  Collaborator,
  DeclineInvitationResult,
  InvitableUsersResult,
  Invitation,
  InviteContributorResult,
  ResendInvitationResult,
  ShareDialogData,
} from "@/data/types";
import { defineResponse, type ResponseSchema } from "./define-response";
import { collaboratorResponse } from "./trips";

const role = z.enum(["manager", "editor", "viewer"]);

/** A pending or declined invitation as `dbInvitationToType` maps it; the share dialog reads no other status. */
const invitationResponse = defineResponse<Invitation>()("Invitation", {
  id: z.uuid(),
  tripId: z.uuid(),
  inviteeUsername: z.string(),
  role,
  status: z.enum(["pending", "declined"]),
  expiresAt: z.iso.datetime(),
  invitedBy: z.uuid(),
  createdAt: z.iso.datetime().optional(),
});

/** What `GET /api/v1/trips/:tripId/collaborators` sends: members and open invitations, for managers. */
export const shareDialogResponse = defineResponse<ShareDialogData>()("ShareDialogData", {
  collaborators: z.array(collaboratorResponse.schema as z.ZodType<Collaborator>),
  currentCollaboratorId: z.uuid().nullable(),
  invitations: z.array(invitationResponse.schema as z.ZodType<Invitation>),
});

/** What `GET /api/v1/users/invitable` sends. */
export const invitableUsersResponse = defineResponse<InvitableUsersResult>()("InvitableUsersResult", {
  users: z.array(z.strictObject({ id: z.uuid(), username: z.string() })),
  hasOtherUsers: z.boolean(),
});

/** What `POST /api/v1/trips/:tripId/invitations` sends: sent, resent, or a refusal the dialog shows. */
export const inviteContributorResponse: ResponseSchema<InviteContributorResult> = {
  name: "InviteContributorResult",
  schema: z.union([
    z.strictObject({ status: z.literal("invited") }),
    z.strictObject({ status: z.literal("resent") }),
    z.strictObject({
      status: z.literal("error"),
      message: z.string(),
      errorCode: z.enum(["invalid-role", "self-invite", "no-account", "already-collaborator", "invite-conflict"]),
    }),
  ]),
};

/** What saving contributor changes, rescinding and dismissing an invitation send. */
export const successStatusResponse = defineResponse<{ status: "success" }>()("SuccessStatus", {
  status: z.literal("success"),
});

/** What `POST /api/v1/invitations/:invitationId/accept` sends. */
export const acceptInvitationResponse = defineResponse<AcceptInvitationResult>()("AcceptInvitationResult", {
  status: z.literal("accepted"),
  tripId: z.uuid(),
});

/** What `POST /api/v1/invitations/:invitationId/decline` sends. */
export const declineInvitationResponse = defineResponse<DeclineInvitationResult>()("DeclineInvitationResult", {
  status: z.literal("declined"),
});

/** What `POST /api/v1/invitations/:invitationId/resend` sends: the new expiry. */
export const resendInvitationResponse = defineResponse<ResendInvitationResult>()("ResendInvitationResult", {
  status: z.literal("success"),
  expiresAt: z.iso.datetime(),
});
