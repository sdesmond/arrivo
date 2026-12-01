import { expect, it } from "vitest";
import { MAX_AVATAR_UPLOAD_BYTES } from "@/lib/utils";
import { getProfile, removeAvatar, updateProfile, uploadAvatar } from "./profile";

it("declares GET and PATCH on /api/v1/me", () => {
  expect(getProfile.method).toBe("GET");
  expect(updateProfile.method).toBe("PATCH");
  expect(updateProfile.path).toBe("/api/v1/me");
  expect(getProfile.body.safeParse({}).success).toBe(true);
  expect(getProfile.body.safeParse({ x: 1 }).success).toBe(false);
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
