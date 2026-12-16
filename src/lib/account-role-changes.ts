import { sql } from "drizzle-orm";
import type { db } from "@/db";
import { users } from "@/db/schema";
import { RoleChangeFailure, UserRole, type ChangeUserRoleInput, type ChangeUserRoleOutcome } from "@/data/types";
import {
  assertAnotherCompletedAdmin,
  LastCompletedAdminError,
  lockAppAndUsersForUpdate,
} from "@/lib/account-lifecycle-locks";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { isRetryableTransactionError } from "@/lib/sql-state";
import { isUuid } from "@/lib/validation-limits";

export type RoleChangeDatabase = Pick<typeof db, "transaction">;

interface AccountRow {
  id: string;
  username: string;
  role: string;
  passwordHash: string | null;
  sessionVersion: number;
}

const fail = (reason: RoleChangeFailure): ChangeUserRoleOutcome => ({ ok: false, reason });

// Request-independent: the caller authenticates and passes the actor ID. Success carries both usernames as read
// under the lock so the caller can record an event after commit. Authority and the actor's session version are
// rechecked under locks so an actor demoted or signed out while waiting is refused, and the transaction commits only
// before the request deadline. Refusals write nothing; unexpected failures propagate and roll back.
export async function changeUserRole(
  database: RoleChangeDatabase,
  caller: { id: string; sessionVersion?: number },
  input: ChangeUserRoleInput
): Promise<ChangeUserRoleOutcome> {
  const { role } = input;
  if (!Object.values(UserRole).includes(role)) return fail(RoleChangeFailure.InvalidRole);
  if (!isUuid(caller.id)) return fail(RoleChangeFailure.Forbidden);
  const actorId = caller.id.toLowerCase();
  const targetIsValidId = isUuid(input.targetUserId);
  const targetId = input.targetUserId.toLowerCase();

  try {
    return await database.transaction((transaction) =>
      guardTransactionDeadline(transaction, async (): Promise<ChangeUserRoleOutcome> => {
        const ids = targetIsValidId ? [actorId, targetId] : [actorId];
        const scope = await lockAppAndUsersForUpdate(transaction, ids);
        if (!scope.appLocked) return fail(RoleChangeFailure.AppUnavailable);
        if (!scope.lockedUserIds.has(actorId)) return fail(RoleChangeFailure.Forbidden);

        const rows = (await transaction.execute(
          sql`select ${users.id} as "id", ${users.username} as "username", ${users.role} as "role", ${users.passwordHash} as "passwordHash",
          ${users.sessionVersion} as "sessionVersion" from ${users} where ${users.id} in (${sql.join(
            ids.map((id) => sql`${id}`),
            sql`, `
          )})`
        )) as unknown as AccountRow[];
        const actor = rows.find((row) => row.id === actorId);
        if (
          !actor ||
          actor.role !== UserRole.Admin ||
          actor.passwordHash === null ||
          caller.sessionVersion === undefined ||
          actor.sessionVersion !== caller.sessionVersion
        ) {
          return fail(RoleChangeFailure.Forbidden);
        }

        const target = targetIsValidId ? rows.find((row) => row.id === targetId) : undefined;
        if (!target) return fail(RoleChangeFailure.NotFound);

        const snapshots = {
          actor: { id: actor.id, username: actor.username },
          target: { id: target.id, username: target.username },
        };
        const completed = target.passwordHash !== null;
        if (role === UserRole.Admin && !completed) return fail(RoleChangeFailure.UnfinishedAccount);
        if (target.role === role) return { ok: true, userId: target.id, role, changed: false, ...snapshots };

        if (role === UserRole.Member && target.role === UserRole.Admin && completed) {
          try {
            await assertAnotherCompletedAdmin(transaction, target.id);
          } catch (error) {
            if (error instanceof LastCompletedAdminError) return fail(RoleChangeFailure.LastAdmin);
            throw error;
          }
        }

        await transaction.execute(sql`update ${users} set role = ${role} where ${users.id} = ${target.id}`);
        return { ok: true, userId: target.id, role, changed: true, ...snapshots };
      })
    );
  } catch (error) {
    if (isRetryableTransactionError(error)) return fail(RoleChangeFailure.Retry);
    throw error;
  }
}
