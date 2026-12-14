import type { CrossTripExpenses, MfaStatus, MyInvitations } from "@/data/types";
import { getMyPendingInvitations } from "@/lib/invitations";
import { getMfaStatus } from "@/lib/mfa-store";
import { listExpensesForUserInRange } from "@/lib/queries";

/**
 * Reads only server-rendered pages had, for phones. Each calls the page's own function unchanged, so what a page
 * hides (a viewer's trips, another user's invitations) stays hidden here.
 */
export async function readMyInvitations(userId: string): Promise<MyInvitations> {
  return { invitations: await getMyPendingInvitations(userId) };
}

export function readMfaStatus(userId: string): Promise<MfaStatus> {
  return getMfaStatus(userId);
}

export function readExpensesInRange(userId: string, startDate: string, endDate: string): Promise<CrossTripExpenses> {
  return listExpensesForUserInRange(userId, startDate, endDate);
}
