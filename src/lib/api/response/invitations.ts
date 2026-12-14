import "server-only";
import { z } from "zod";
import type { MyInvitations, PendingInvitation } from "@/data/types";
import { defineResponse } from "./define-response";

const pendingInvitation = defineResponse<PendingInvitation>()("PendingInvitation", {
  id: z.uuid(),
  tripId: z.uuid(),
  tripName: z.string(),
  inviterName: z.string(),
  inviterUsername: z.string(),
  role: z.enum(["manager", "editor", "viewer"]),
  expiresAt: z.iso.datetime(),
});

/** What `GET /api/v1/invitations` sends: the caller's pending, unexpired invitations. */
export const myInvitationsResponse = defineResponse<MyInvitations>()("MyInvitations", {
  invitations: z.array(pendingInvitation.schema as z.ZodType<PendingInvitation>),
});
