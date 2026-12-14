// @vitest-environment node
import { expect, it } from "vitest";
import type { userCompanions, userLoyaltyNumbers, userWishlistDestinations } from "@/db/schema";
import { dbCompanionToType, dbLoyaltyToType, dbWishlistToType } from "@/lib/db-mappers";
import {
  appRoleResponse,
  avatarRemovalResponse,
  avatarUploadResponse,
  companionIdResponse,
  loyaltyNumberResponse,
  updatedProfileResponse,
  userProfileResponse,
  wishlistDestinationResponse,
} from "./profile";

const uuid = (suffix: number) => `123e4567-e89b-42d3-a456-4266141740${String(suffix).padStart(2, "0")}`;
const wire = (value: unknown) => JSON.parse(JSON.stringify(value));
const accepts = (response: { schema: { safeParse(value: unknown): { success: boolean } } }, body: unknown) =>
  response.schema.safeParse(body).success;

const loyaltyRow = {
  id: uuid(2),
  userId: uuid(1),
  programName: "Air",
  memberNumber: "123",
  position: 0,
} as unknown as typeof userLoyaltyNumbers.$inferSelect;
const wishlistRow = {
  id: uuid(3),
  userId: uuid(1),
  name: "Lisbon",
  position: 0,
} as unknown as typeof userWishlistDestinations.$inferSelect;
const companionRow = {
  id: uuid(4),
  userId: uuid(1),
  name: "Grace",
  age: null,
  passportNumber: null,
  passportExpiry: null,
  passportNationality: null,
  knownTravelerNumber: null,
  username: null,
  position: 0,
} as unknown as typeof userCompanions.$inferSelect;

const sparseProfile = {
  id: uuid(1),
  name: null,
  username: "ada",
  image: null,
  dateFormat: null,
  currency: null,
  distanceUnit: null,
  walkThresholdMeters: null,
  passportNumber: null,
  passportExpiry: null,
  passportNationality: null,
  knownTravelerNumber: null,
  warningThreshold: 80,
  dangerThreshold: 90,
  loyaltyNumbers: [],
  wishlistDestinations: [],
  companions: [],
};

it("matches a sparse profile with nothing set", () => {
  expect(accepts(userProfileResponse, sparseProfile)).toBe(true);
});

it("matches a full profile built from the mappers", () => {
  const body = wire({
    ...sparseProfile,
    name: "Ada",
    image: "/a.webp",
    dateFormat: "iso",
    currency: "EUR",
    distanceUnit: "km",
    transitMode: "walk",
    walkThresholdMeters: 800,
    passportNumber: "P1",
    passportExpiry: "2030-01-02",
    passportNationality: "FR",
    knownTravelerNumber: "K1",
    defaultCoverType: "map",
    loyaltyNumbers: [dbLoyaltyToType(loyaltyRow)],
    wishlistDestinations: [dbWishlistToType(wishlistRow)],
    companions: [
      dbCompanionToType(companionRow),
      dbCompanionToType({
        ...companionRow,
        age: 7,
        passportNumber: "P2",
        passportExpiry: "2031-02-03",
        passportNationality: "US",
        knownTravelerNumber: "K2",
        username: "grace",
      } as never),
    ],
  });
  expect(accepts(userProfileResponse, body)).toBe(true);
});

it.each([
  [{ ...sparseProfile, passwordHash: "x" }],
  [{ ...sparseProfile, transitMode: "fly" }],
  [{ ...sparseProfile, defaultCoverType: "none" }],
  [{ ...sparseProfile, companions: [{ id: uuid(4), name: "G", position: 0, age: null }] }],
  [{ ...sparseProfile, image: undefined, name: undefined }],
])("rejects %j", (body) => {
  expect(accepts(userProfileResponse, wire(body))).toBe(false);
});

it("matches the small profile bodies", () => {
  expect(accepts(appRoleResponse, { isAdmin: false })).toBe(true);
  expect(accepts(appRoleResponse, {})).toBe(false);
  expect(accepts(updatedProfileResponse, { name: null, username: "ada" })).toBe(true);
  expect(accepts(updatedProfileResponse, { name: "Ada", username: "ada" })).toBe(true);
  expect(accepts(updatedProfileResponse, { name: "Ada" })).toBe(false);
  expect(accepts(companionIdResponse, { id: uuid(4) })).toBe(true);
  expect(accepts(companionIdResponse, { id: uuid(4), name: "x" })).toBe(false);
  expect(accepts(loyaltyNumberResponse, wire(dbLoyaltyToType(loyaltyRow)))).toBe(true);
  expect(accepts(loyaltyNumberResponse, { id: uuid(2) })).toBe(false);
  expect(accepts(wishlistDestinationResponse, wire(dbWishlistToType(wishlistRow)))).toBe(true);
  expect(accepts(wishlistDestinationResponse, { id: uuid(3), name: "x", position: 0, userId: "x" })).toBe(false);
});

it("matches the avatar bodies, a URL on upload and null on removal", () => {
  expect(accepts(avatarUploadResponse, { image: "/uploads/a.webp" })).toBe(true);
  expect(accepts(avatarUploadResponse, { image: null })).toBe(false);
  expect(accepts(avatarRemovalResponse, { image: null })).toBe(true);
  expect(accepts(avatarRemovalResponse, { image: "/a.webp" })).toBe(false);
});
