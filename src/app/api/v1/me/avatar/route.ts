import { apiRoute } from "@/lib/api/route";
import { avatarRemovalResponse, avatarUploadResponse } from "@/lib/api/response/profile";
import { removeAvatar as removeContract, uploadAvatar as uploadContract } from "@/lib/api/contract/profile";
import { removeAvatar, uploadAvatar } from "@/lib/services/profile-avatar";

// Neither method takes an `Idempotency-Key`: every upload stores a fresh file, and a removal is already repeatable.
export const PUT = apiRoute(uploadContract, ({ actor, body, file }) => uploadAvatar(actor, body, file!), {
  response: avatarUploadResponse,
});

export const DELETE = apiRoute(removeContract, ({ actor, body }) => removeAvatar(actor, body), {
  response: avatarRemovalResponse,
});
