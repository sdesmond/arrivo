import { z } from "zod";
import {
  CoverType,
  TransitMode,
  type AppRoleStatus,
  type LoyaltyNumber,
  type UserProfile,
  type WishlistDestination,
} from "@/data/types";
import { USERNAME_MAX_LENGTH, validateUsername } from "@/lib/username";
import { MAX_AVATAR_UPLOAD_BYTES } from "@/lib/utils";
import {
  FIELD_LIMITS,
  isValidIsoDate,
  MAX_COMPANION_AGE,
  MAX_WALK_THRESHOLD_METERS,
  overLimitMessage,
} from "@/lib/validation-limits";
import { defineEndpoint } from "../endpoint";

/** The signed-in user's profile with loyalty numbers, wishlist and companions in position order. No credentials. */
export const getProfile = defineEndpoint<UserProfile>()({
  method: "GET",
  path: "/api/v1/me",
  params: z.object({}),
  body: z.strictObject({}),
});

/** Whether the signed-in user is an app admin right now. */
export const getAppRole = defineEndpoint<AppRoleStatus>()({
  method: "GET",
  path: "/api/v1/me/app-role",
  params: z.object({}),
  body: z.strictObject({}),
});

// PostgreSQL text cannot store NUL, so free text bound for a text column refuses it with a field error.
const hasNoNullCharacter = (value: string | null | undefined) => !value?.includes("\0");
const NULL_CHARACTER_ERROR = "Text must not contain a null character.";
const limited = (label: string, max: number) =>
  z.string().max(max, overLimitMessage(label, max)).refine(hasNoNullCharacter, NULL_CHARACTER_ERROR);
/** Trimmed; blank stores as null, like a cleared field. */
const nullableCompanionText = (schema: z.ZodString) =>
  schema
    .nullable()
    .transform((value) => value || null)
    .optional();
const limitedCompanionText = (label: string, max: number) =>
  nullableCompanionText(
    z.string().trim().max(max, overLimitMessage(label, max)).refine(hasNoNullCharacter, NULL_CHARACTER_ERROR)
  );
const percentage = (label: string) =>
  z
    .number()
    .int(`${label} must be a whole number.`)
    .min(0, `${label} must be between 0 and 100.`)
    .max(100, `${label} must be between 0 and 100.`);

/** Fields that stay as they were when omitted; `null` clears the nullable ones. */
export const updateProfileBody = z.strictObject({
  name: z
    .string()
    .trim()
    .max(FIELD_LIMITS.profileName, overLimitMessage("Name", FIELD_LIMITS.profileName))
    .refine(hasNoNullCharacter, NULL_CHARACTER_ERROR)
    .optional(),
  username: z
    .string()
    .superRefine((value, context) => {
      const message = validateUsername(value);
      if (message) context.addIssue({ code: "custom", message });
    })
    .optional(),
  dateFormat: z.enum(["MM/DD/YYYY", "DD/MM/YYYY"], "Invalid date format.").optional(),
  currency: z
    .string()
    .refine((value) => /^[A-Z]{3}$/.test(value), { message: "Currency must be a 3-letter ISO code." })
    .optional(),
  distanceUnit: z.enum(["imperial", "metric"], "Invalid distance unit.").optional(),
  transitMode: z
    .enum(Object.values(TransitMode) as [TransitMode, ...TransitMode[]], "Invalid transit mode.")
    .nullable()
    .optional(),
  walkThresholdMeters: z
    .number()
    .int("Walk threshold must be a positive integer.")
    .positive("Walk threshold must be a positive integer.")
    .max(MAX_WALK_THRESHOLD_METERS, `Walk threshold must be ${MAX_WALK_THRESHOLD_METERS} meters or less.`)
    .nullable()
    .optional(),
  defaultCoverType: z.enum(Object.values(CoverType) as [CoverType, ...CoverType[]], "Invalid cover type.").optional(),
  passportNumber: limitedCompanionText("Passport number", FIELD_LIMITS.passportNumber),
  passportExpiry: z
    .string()
    .refine(isValidIsoDate, { message: "Passport expiry must be a valid date (YYYY-MM-DD)." })
    .nullable()
    .optional(),
  passportNationality: limitedCompanionText("Nationality", FIELD_LIMITS.passportNationality),
  knownTravelerNumber: limitedCompanionText("Known traveler number", FIELD_LIMITS.knownTravelerNumber),
  warningThreshold: percentage("Warning threshold").optional(),
  dangerThreshold: percentage("Danger threshold").optional(),
});

/** Partial edit of the signed-in user's own profile fields. Answers with the saved name and username only. */
export const updateProfile = defineEndpoint<{ name: string | null; username: string }>()({
  method: "PATCH",
  path: "/api/v1/me",
  params: z.object({}),
  body: updateProfileBody,
});

/**
 * Replaces the signed-in user's photo with the uploaded image (multipart `file` part), re-encoded as a 256x256 WebP.
 * Answers with the new image URL. No `Idempotency-Key`: each attempt stores a fresh file.
 */
export const uploadAvatar = defineEndpoint<{ image: string }>()({
  method: "PUT",
  path: "/api/v1/me/avatar",
  params: z.object({}),
  body: z.strictObject({}),
  multipart: { maxFileBytes: MAX_AVATAR_UPLOAD_BYTES },
});

/** Removes the signed-in user's photo. Answers `{ image: null }`, also when there was none. */
export const removeAvatar = defineEndpoint<{ image: null }>()({
  method: "DELETE",
  path: "/api/v1/me/avatar",
  params: z.object({}),
  body: z.strictObject({}),
});

const required = (message: string, label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, message)
    .max(max, overLimitMessage(label, max))
    .refine(hasNoNullCharacter, NULL_CHARACTER_ERROR);
const listItemParams = z.object({ id: z.uuid().toLowerCase() });

const companionFields = z.strictObject({
  name: required("Companion name is required.", "Companion name", FIELD_LIMITS.companionName),
  age: z
    .number()
    .int("Age must be a whole number.")
    .min(0, `Age must be between 0 and ${MAX_COMPANION_AGE}.`)
    .max(MAX_COMPANION_AGE, `Age must be between 0 and ${MAX_COMPANION_AGE}.`)
    .nullable()
    .optional(),
  passportNumber: limitedCompanionText("Passport number", FIELD_LIMITS.passportNumber),
  passportExpiry: updateProfileBody.shape.passportExpiry,
  passportNationality: limitedCompanionText("Nationality", FIELD_LIMITS.passportNationality),
  knownTravelerNumber: limitedCompanionText("Known traveler number", FIELD_LIMITS.knownTravelerNumber),
  username: limitedCompanionText("Username", USERNAME_MAX_LENGTH),
});

export const addCompanion = defineEndpoint<{ id: string }>()({
  method: "POST",
  path: "/api/v1/me/companions",
  params: z.object({}),
  body: companionFields.extend({ id: listItemParams.shape.id }),
});

export const updateCompanion = defineEndpoint<{ id: string }>()({
  method: "PATCH",
  path: "/api/v1/me/companions/:id",
  params: listItemParams,
  body: companionFields.partial(),
});

export const deleteCompanion = defineEndpoint<void>()({
  method: "DELETE",
  path: "/api/v1/me/companions/:id",
  params: listItemParams,
  body: z.strictObject({}),
  status: 204,
});

/** Adds a loyalty number under the client id, last in the list. A retry of the same id and content returns the row. */
export const addLoyaltyNumber = defineEndpoint<LoyaltyNumber>()({
  method: "POST",
  path: "/api/v1/me/loyalty-numbers",
  params: z.object({}),
  body: z.strictObject({
    id: z.uuid().toLowerCase(),
    programName: required("Program name is required.", "Program name", FIELD_LIMITS.loyaltyProgram),
    memberNumber: required("Member number is required.", "Member number", FIELD_LIMITS.loyaltyNumber),
  }),
});

/** An already-absent or foreign id is a quiet 204, so the answer never shows who owns an id. */
export const deleteLoyaltyNumber = defineEndpoint<void>()({
  method: "DELETE",
  path: "/api/v1/me/loyalty-numbers/:id",
  params: listItemParams,
  body: z.strictObject({}),
  status: 204,
});

/** Adds a wishlist destination under the client id, last in the list. A retry of the same id and content returns the row. */
export const addWishlistDestination = defineEndpoint<WishlistDestination>()({
  method: "POST",
  path: "/api/v1/me/wishlist",
  params: z.object({}),
  body: z.strictObject({
    id: z.uuid().toLowerCase(),
    name: required("Destination name is required.", "Destination name", FIELD_LIMITS.wishlistDestination),
  }),
});

/** An already-absent or foreign id is a quiet 204, so the answer never shows who owns an id. */
export const deleteWishlistDestination = defineEndpoint<void>()({
  method: "DELETE",
  path: "/api/v1/me/wishlist/:id",
  params: listItemParams,
  body: z.strictObject({}),
  status: 204,
});
