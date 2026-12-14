import { expect, it } from "vitest";
import { MAX_AVATAR_UPLOAD_BYTES } from "@/lib/utils";
import { USERNAME_MAX_LENGTH } from "@/lib/username";
import {
  addCompanion,
  addLoyaltyNumber,
  addWishlistDestination,
  deleteLoyaltyNumber,
  deleteCompanion,
  deleteWishlistDestination,
  getAppRole,
  getProfile,
  removeAvatar,
  updateProfile,
  updateCompanion,
  uploadAvatar,
} from "./profile";

it("declares GET and PATCH on /api/v1/me", () => {
  expect(getProfile.method).toBe("GET");
  expect(updateProfile.method).toBe("PATCH");
  expect(updateProfile.path).toBe("/api/v1/me");
  expect(getProfile.body.safeParse({}).success).toBe(true);
  expect(getProfile.body.safeParse({ x: 1 }).success).toBe(false);
});

it("declares a GET on /api/v1/me/app-role with empty inputs", () => {
  expect([getAppRole.method, getAppRole.path]).toEqual(["GET", "/api/v1/me/app-role"]);
  expect(getAppRole.params.parse({})).toEqual({});
  expect(getAppRole.body.safeParse({}).success).toBe(true);
  expect(getAppRole.body.safeParse({ userId: "other" }).success).toBe(false);
});

it("accepts a partial body, including an empty one and explicit nulls", () => {
  expect(updateProfile.body.parse({})).toEqual({});
  expect(updateProfile.body.parse({ name: "  Ada  " })).toEqual({ name: "Ada" });
  expect(
    updateProfile.body.parse({
      passportNumber: null,
      knownTravelerNumber: null,
      transitMode: null,
      passportExpiry: null,
    })
  ).toEqual({ passportNumber: null, knownTravelerNumber: null, transitMode: null, passportExpiry: null });
});

it("rejects unknown and privileged keys", () => {
  for (const key of ["role", "passwordHash", "totpSecret", "id", "image"])
    expect(updateProfile.body.safeParse({ [key]: "x" }).success).toBe(false);
});

it("names the failed username rule", () => {
  const messageFor = (username: string) => updateProfile.body.safeParse({ username }).error?.issues[0].message;
  expect(messageFor("al")).toBe("Username must be 3–30 characters.");
  expect(messageFor("-bad-name")).toBe(
    "Use letters, numbers, dots, dashes or underscores, starting with a letter or number."
  );
  expect(messageFor("   ")).toBe("Enter a username.");
});

it("applies the field limits", () => {
  const rejected = [
    { name: "x".repeat(101) },
    { username: "al" },
    { passportNumber: "x".repeat(21) },
    { passportNationality: "x".repeat(51) },
    { knownTravelerNumber: "x".repeat(21) },
    { currency: "usd" },
    { currency: "" },
    { dateFormat: "YYYY" },
    { distanceUnit: "parsec" },
    { transitMode: "boat" },
    { walkThresholdMeters: 0 },
    { walkThresholdMeters: 1.5 },
    { walkThresholdMeters: 5001 },
    { defaultCoverType: "video" },
    { passportExpiry: "2026-02-30" },
    { warningThreshold: -1 },
    { warningThreshold: 55.5 },
    { dangerThreshold: 55.5 },
    { dangerThreshold: 101 },
  ];
  for (const body of rejected) expect(updateProfile.body.safeParse(body).success, JSON.stringify(body)).toBe(false);
  expect(updateProfile.body.safeParse({ name: ` ${"x".repeat(100)} ` }).success).toBe(true);
  expect(updateProfile.body.safeParse({ walkThresholdMeters: 5000, passportExpiry: "2030-01-31" }).success).toBe(true);
});

it("declares a multipart PUT and a plain DELETE on /api/v1/me/avatar, both with an empty body", () => {
  expect(uploadAvatar.method).toBe("PUT");
  expect(uploadAvatar.path).toBe("/api/v1/me/avatar");
  expect(uploadAvatar.multipart).toEqual({ maxFileBytes: MAX_AVATAR_UPLOAD_BYTES });
  expect(removeAvatar.method).toBe("DELETE");
  expect(removeAvatar.path).toBe("/api/v1/me/avatar");
  expect(removeAvatar.multipart).toBeUndefined();
  for (const endpoint of [uploadAvatar, removeAvatar]) {
    expect(endpoint.body.safeParse({}).success).toBe(true);
    expect(endpoint.body.safeParse({ extra: 1 }).success).toBe(false);
  }
});

const id = "123E4567-E89B-12D3-A456-426614174000";

it.each(["name", "passportNumber", "passportNationality", "knownTravelerNumber", "username"])(
  "rejects embedded NUL in companion %s",
  (field) => {
    const invalid = { [field]: "Ab\u0000cd" };
    for (const result of [
      addCompanion.body.safeParse({ id, name: "Alex", ...invalid }),
      updateCompanion.body.safeParse(invalid),
    ]) {
      expect(result.success).toBe(false);
      expect(result.error?.issues[0].path).toEqual([field]);
    }
  }
);

it.each([
  ["name", (value: string) => updateProfile.body.safeParse({ name: value })],
  ["passportNationality", (value: string) => updateProfile.body.safeParse({ passportNationality: value })],
  ["passportNumber", (value: string) => updateProfile.body.safeParse({ passportNumber: value })],
  ["knownTravelerNumber", (value: string) => updateProfile.body.safeParse({ knownTravelerNumber: value })],
  ["programName", (value: string) => addLoyaltyNumber.body.safeParse({ id, programName: value, memberNumber: "1" })],
  ["memberNumber", (value: string) => addLoyaltyNumber.body.safeParse({ id, programName: "Sky", memberNumber: value })],
  ["name", (value: string) => addWishlistDestination.body.safeParse({ id, name: value })],
])("rejects embedded NUL in profile, loyalty and wishlist %s", (field, parse) => {
  const result = parse("Ab\u0000cd");
  expect(result.success).toBe(false);
  expect(result.error?.issues[0].path).toEqual([field]);
  expect(result.error?.issues[0].message).toBe("Text must not contain a null character.");
});

it.each([
  { name: " " },
  { name: "x".repeat(51) },
  { age: -1 },
  { age: 121 },
  { age: 1.5 },
  { passportExpiry: "2026-02-30" },
  { extra: true },
])("rejects invalid companion fields %o", (fields) => {
  expect(addCompanion.body.safeParse({ id, name: "Alex", ...fields }).success).toBe(false);
  expect(updateCompanion.body.safeParse(fields).success).toBe(false);
});

it("normalizes create and preserves the distinction between omitted and cleared PATCH fields", () => {
  expect(addCompanion.body.parse({ id, name: " Alex ", age: 0, passportNumber: " P1 " })).toEqual({
    id: id.toLowerCase(),
    name: "Alex",
    age: 0,
    passportNumber: "P1",
  });
  expect(updateCompanion.body.parse({ age: null, passportExpiry: null })).toEqual({ age: null, passportExpiry: null });
  expect(updateCompanion.body.parse({})).toEqual({});
  expect(updateCompanion.params.parse({ id }).id).toBe(id.toLowerCase());
  expect(deleteCompanion.status).toBe(204);
});

it("declares the four list endpoints", () => {
  expect([addLoyaltyNumber.method, addLoyaltyNumber.path]).toEqual(["POST", "/api/v1/me/loyalty-numbers"]);
  expect([deleteLoyaltyNumber.method, deleteLoyaltyNumber.path, deleteLoyaltyNumber.status]).toEqual([
    "DELETE",
    "/api/v1/me/loyalty-numbers/:id",
    204,
  ]);
  expect([addWishlistDestination.method, addWishlistDestination.path]).toEqual(["POST", "/api/v1/me/wishlist"]);
  expect([deleteWishlistDestination.method, deleteWishlistDestination.path, deleteWishlistDestination.status]).toEqual([
    "DELETE",
    "/api/v1/me/wishlist/:id",
    204,
  ]);
});

it("trims values and lowercases the client id", () => {
  expect(addLoyaltyNumber.body.parse({ id, programName: "  Sky  ", memberNumber: " 42 " })).toEqual({
    id: id.toLowerCase(),
    programName: "Sky",
    memberNumber: "42",
  });
  expect(addWishlistDestination.body.parse({ id, name: "  Kyoto " })).toEqual({ id: id.toLowerCase(), name: "Kyoto" });
  expect(deleteLoyaltyNumber.params.parse({ id }).id).toBe(id.toLowerCase());
  expect(deleteWishlistDestination.params.parse({ id }).id).toBe(id.toLowerCase());
});

it("requires every field, rejects blanks, unknown keys and overruns with the limit message", () => {
  const messageFor = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
    result.error?.issues[0].message;
  expect(addLoyaltyNumber.body.safeParse({ id, programName: "Sky" }).success).toBe(false);
  expect(addLoyaltyNumber.body.safeParse({ id, programName: "  ", memberNumber: "1" }).success).toBe(false);
  expect(addLoyaltyNumber.body.safeParse({ id, programName: "Sky", memberNumber: "1", extra: 1 }).success).toBe(false);
  expect(addLoyaltyNumber.body.safeParse({ programName: "Sky", memberNumber: "1" }).success).toBe(false);
  expect(messageFor(addLoyaltyNumber.body.safeParse({ id, programName: "x".repeat(101), memberNumber: "1" }))).toBe(
    "Program name must be 100 characters or fewer."
  );
  expect(messageFor(addLoyaltyNumber.body.safeParse({ id, programName: "Sky", memberNumber: "x".repeat(51) }))).toBe(
    "Member number must be 50 characters or fewer."
  );
  expect(addWishlistDestination.body.safeParse({ id, name: " " }).success).toBe(false);
  expect(addWishlistDestination.body.safeParse({ id, name: "Kyoto", extra: 1 }).success).toBe(false);
  expect(messageFor(addWishlistDestination.body.safeParse({ id, name: "x".repeat(101) }))).toBe(
    "Destination name must be 100 characters or fewer."
  );
  expect(deleteLoyaltyNumber.params.safeParse({ id: "nope" }).success).toBe(false);
});

it.each(["passportNumber", "passportNationality", "knownTravelerNumber"])(
  "trims profile %s and stores a blank as null",
  (field) => {
    expect(updateProfile.body.parse({ [field]: "  AB1  " })).toEqual({ [field]: "AB1" });
    expect(updateProfile.body.parse({ [field]: "   " })).toEqual({ [field]: null });
    expect(updateProfile.body.parse({ [field]: null })).toEqual({ [field]: null });
    expect(updateProfile.body.parse({})).toEqual({});
  }
);

it("limits a companion username to the username length, measured after trimming", () => {
  expect(
    addCompanion.body.safeParse({ id, name: "Alex", username: ` ${"a".repeat(USERNAME_MAX_LENGTH)} ` }).success
  ).toBe(true);
  const result = updateCompanion.body.safeParse({ username: "a".repeat(USERNAME_MAX_LENGTH + 1) });
  expect(result.success).toBe(false);
  expect(result.error?.issues[0].path).toEqual(["username"]);
});
