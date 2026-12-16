import "server-only";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { users } from "@/db/schema";
import type { Actor } from "@/data/types";
import { removeAvatar as removeContract, uploadAvatar as uploadContract } from "@/lib/api/contract/profile";
import { AvatarImageError, processAvatarImage } from "@/lib/avatar-image";
import { discardStoredFile, queueFileDeletions, removeQueuedFiles, type QueuedFileDeletion } from "@/lib/file-cleanup";
import { assertWithinRateLimit } from "@/lib/rate-limit";
import { guardTransactionDeadline } from "@/lib/request-deadline";
import { getStorageAdapter } from "@/lib/storage/storage-adapter";
import {
  assertUploadContentMatchesType,
  assertValidAvatarUpload,
  createUploadStorageName,
  UploadInvalidError,
} from "@/lib/upload-policy";

// Sets the user's image and queues the file it replaced, in the same transaction. The row is locked first, so
// overlapping swaps queue and each one replaces (and later deletes) the file the previous one saved; reading the old
// URL outside the lock let two uploads see the same one and orphan the other's file.
async function swapImage(userId: string, nextUrl: string | null): Promise<QueuedFileDeletion[]> {
  return db.transaction((transaction) =>
    guardTransactionDeadline(transaction, async () => {
      const [row] = await transaction
        .select({ image: users.image })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
        .for("update");
      await transaction.update(users).set({ image: nextUrl }).where(eq(users.id, userId));
      const previousUrl = row?.image ?? null;
      if (!previousUrl || previousUrl === nextUrl) return [];
      return queueFileDeletions(transaction, [previousUrl]);
    })
  );
}

/**
 * Stores an uploaded photo as the user's avatar: re-encoded to a 256x256 WebP, metadata dropped. Type, size and
 * content checks and the rate limit run before the expensive decode and before anything is stored. A failed DB write
 * removes the new file; the replaced file is removed only after the swap commits. There is no `Idempotency-Key`.
 */
export async function uploadAvatar(actor: Actor, input: unknown, file: File): Promise<{ image: string }> {
  uploadContract.body.parse(input);
  assertValidAvatarUpload(file);
  await assertUploadContentMatchesType(file);
  // After validation, so a rejected file costs nothing; before the decode, which is the expensive part.
  assertWithinRateLimit("avatarUpload", actor.userId);

  let processed: Buffer;
  try {
    processed = await processAvatarImage(Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    if (error instanceof AvatarImageError) throw new UploadInvalidError(error.message);
    throw error;
  }

  const storageName = createUploadStorageName("user-avatar", actor.userId, "image/webp");
  const url = await getStorageAdapter().put(
    storageName,
    new File([new Uint8Array(processed)], "avatar.webp", { type: "image/webp" })
  );

  let queued: QueuedFileDeletion[];
  try {
    queued = await swapImage(actor.userId, url);
  } catch (error) {
    await discardStoredFile(url);
    throw error;
  }

  if (queued.length) await removeQueuedFiles(queued);
  revalidatePath("/", "layout");
  return { image: url };
}

/** Clears the user's avatar and removes its file once the change commits. Repeatable: no avatar is not an error. */
export async function removeAvatar(actor: Actor, input: unknown): Promise<{ image: null }> {
  removeContract.body.parse(input);
  const queued = await swapImage(actor.userId, null);
  if (queued.length) await removeQueuedFiles(queued);
  revalidatePath("/", "layout");
  return { image: null };
}
