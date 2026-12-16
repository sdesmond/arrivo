import "server-only";
import { z } from "zod";
import type { AppRoleStatus, Companion, LoyaltyNumber, UserProfile, WishlistDestination } from "@/data/types";
import { defineResponse } from "./define-response";

const loyaltyNumber = defineResponse<LoyaltyNumber>()("LoyaltyNumber", {
  id: z.uuid(),
  programName: z.string(),
  memberNumber: z.string(),
  position: z.number().int(),
});

const wishlistDestination = defineResponse<WishlistDestination>()("WishlistDestination", {
  id: z.uuid(),
  name: z.string(),
  position: z.number().int(),
});

/** A companion as `dbCompanionToType` maps it: each unset field is left out, not null. */
const companion = defineResponse<Companion>()("Companion", {
  id: z.uuid(),
  name: z.string(),
  age: z.number().int().optional(),
  passportNumber: z.string().optional(),
  passportExpiry: z.iso.date().optional(),
  passportNationality: z.string().optional(),
  knownTravelerNumber: z.string().optional(),
  username: z.string().optional(),
  position: z.number().int(),
});

/** What `GET /api/v1/me` sends, as `getUserById` builds it; unset settings are null, an unset mode or cover type is left out. */
export const userProfileResponse = defineResponse<UserProfile>()("UserProfile", {
  id: z.uuid(),
  name: z.string().nullable(),
  username: z.string(),
  image: z.string().nullable(),
  dateFormat: z.string().nullable(),
  currency: z.string().nullable(),
  distanceUnit: z.string().nullable(),
  transitMode: z.enum(["walk", "drive", "transit"]).optional(),
  walkThresholdMeters: z.number().int().nullable(),
  passportNumber: z.string().nullable(),
  passportExpiry: z.iso.date().nullable(),
  passportNationality: z.string().nullable(),
  knownTravelerNumber: z.string().nullable(),
  defaultCoverType: z.enum(["photo", "map", "graphic"]).optional(),
  warningThreshold: z.number().int(),
  dangerThreshold: z.number().int(),
  loyaltyNumbers: z.array(loyaltyNumber.schema as z.ZodType<LoyaltyNumber>),
  wishlistDestinations: z.array(wishlistDestination.schema as z.ZodType<WishlistDestination>),
  companions: z.array(companion.schema as z.ZodType<Companion>),
});

/** What `GET /api/v1/me/app-role` sends. */
export const appRoleResponse = defineResponse<AppRoleStatus>()("AppRoleStatus", { isAdmin: z.boolean() });

/** What `PATCH /api/v1/me` sends: the saved name and username only. */
export const updatedProfileResponse = defineResponse<{ name: string | null; username: string }>()("UpdatedProfile", {
  name: z.string().nullable(),
  username: z.string(),
});

/** What adding or editing a companion sends. */
export const companionIdResponse = defineResponse<{ id: string }>()("CompanionId", { id: z.uuid() });

/** What `POST /api/v1/me/loyalty-numbers` sends. */
export const loyaltyNumberResponse = loyaltyNumber;

/** What `POST /api/v1/me/wishlist` sends. */
export const wishlistDestinationResponse = wishlistDestination;

/** What `PUT /api/v1/me/avatar` sends: the stored image URL. */
export const avatarUploadResponse = defineResponse<{ image: string }>()("AvatarUpload", { image: z.string() });

/** What `DELETE /api/v1/me/avatar` sends. */
export const avatarRemovalResponse = defineResponse<{ image: null }>()("AvatarRemoval", { image: z.null() });
