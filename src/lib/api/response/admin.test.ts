// @vitest-environment node
import { expect, it } from "vitest";
import {
  activityPageResponse,
  activityRetentionResponse,
  activityRetentionSavedResponse,
  adminAccountDeletedResponse,
  adminDeletionPreviewResponse,
  adminPasswordResetResponse,
  adminSetupLinkResponse,
  mfaRequiredResponse,
  overviewMetricResponse,
  roleChangedResponse,
  setupLinkTargetResponse,
  updateStatusResponse,
  usernameAvailabilityResponse,
} from "./admin";

const accepts = (response: { schema: { safeParse: (value: unknown) => { success: boolean } } }, body: unknown) =>
  response.schema.safeParse(body).success;
const uuid = "123e4567-e89b-42d3-a456-426614174000";
const at = "2026-08-02T10:00:00.000Z";

const event = { id: uuid, type: "sign_in", actorUsername: "ada", occurredAt: at };
const fullEvent = {
  ...event,
  type: "trip_updated",
  targetUsername: "grace",
  targetKnown: true,
  startedAt: at,
  ongoing: false,
  tripId: uuid,
};

it("matches the activity page, sparse and full", () => {
  const sparse = { events: [{ ...event, actorUsername: null }], actors: [], loadedAt: at };
  expect(accepts(activityPageResponse, sparse)).toBe(true);
  const full = {
    events: [fullEvent],
    actors: [{ id: uuid, username: "ada" }],
    loadedAt: at,
    nextCursor: "c",
    invalidRange: true,
  };
  expect(accepts(activityPageResponse, full)).toBe(true);
  expect(accepts(activityPageResponse, { ...sparse, nextCursor: null })).toBe(false);
  expect(accepts(activityPageResponse, { ...sparse, events: [{ ...event, type: "nope" }] })).toBe(false);
  expect(accepts(activityPageResponse, { ...sparse, events: [{ ...event, ip: "1.2.3.4" }] })).toBe(false);
});

it("matches the retention bodies", () => {
  expect(accepts(activityRetentionResponse, { days: 90, expired: false, checkedAt: at })).toBe(true);
  expect(accepts(activityRetentionResponse, { days: 91, expired: false, checkedAt: at })).toBe(false);
  expect(accepts(activityRetentionSavedResponse, { days: 365 })).toBe(true);
  expect(accepts(activityRetentionSavedResponse, { days: 365, changed: true })).toBe(false);
});

it("matches an overview metric, measured or unavailable", () => {
  for (const value of ["1.2.3", "Healthy", 42, [event]])
    expect(accepts(overviewMetricResponse, { status: "ok", value, checkedAt: at })).toBe(true);
  expect(accepts(overviewMetricResponse, { status: "unavailable", checkedAt: at })).toBe(true);
  expect(accepts(overviewMetricResponse, { status: "unavailable", value: 1, checkedAt: at })).toBe(false);
  expect(accepts(overviewMetricResponse, { status: "ok", checkedAt: at })).toBe(false);
  expect(accepts(overviewMetricResponse, { status: "ok", value: null, checkedAt: at })).toBe(false);
});

it("matches the update status with and without an update", () => {
  expect(accepts(updateStatusResponse, { update: null })).toBe(true);
  expect(accepts(updateStatusResponse, { update: { version: "1.2.0", url: "https://example.com" } })).toBe(true);
  expect(accepts(updateStatusResponse, {})).toBe(false);
});

it("matches the user management bodies", () => {
  expect(accepts(mfaRequiredResponse, { required: true })).toBe(true);
  expect(accepts(mfaRequiredResponse, { required: "yes" })).toBe(false);
  const preview = {
    userId: uuid,
    username: "ada",
    setupComplete: true,
    transferredTripCount: 1,
    deletedTripCount: 0,
    fingerprint: "abc",
  };
  expect(accepts(adminDeletionPreviewResponse, preview)).toBe(true);
  expect(accepts(adminDeletionPreviewResponse, { ...preview, deletedTripCount: -1 })).toBe(false);
  expect(accepts(adminAccountDeletedResponse, { userId: uuid, username: "ada" })).toBe(true);
  expect(accepts(adminAccountDeletedResponse, { signedOut: true, redirectTo: "/sign-in" })).toBe(true);
  expect(accepts(adminAccountDeletedResponse, { userId: uuid, signedOut: true })).toBe(false);
  expect(accepts(usernameAvailabilityResponse, { available: false })).toBe(true);
  const link = { userId: uuid, username: "ada", setupUrl: "https://x/open", expiresAt: at };
  expect(accepts(adminSetupLinkResponse, link)).toBe(true);
  expect(accepts(adminSetupLinkResponse, { ...link, expiresAt: "soon" })).toBe(false);
  expect(
    accepts(adminPasswordResetResponse, { userId: uuid, username: "ada", resetUrl: "https://x", expiresAt: at })
  ).toBe(true);
  expect(accepts(adminPasswordResetResponse, link)).toBe(false);
  expect(accepts(setupLinkTargetResponse, { userId: uuid, state: "completed" })).toBe(true);
  expect(accepts(setupLinkTargetResponse, { userId: uuid, state: "unfinished", setupExpiresAt: at })).toBe(true);
  expect(accepts(setupLinkTargetResponse, { userId: uuid, state: "gone" })).toBe(false);
  expect(accepts(roleChangedResponse, { userId: uuid, role: "admin", changed: true })).toBe(true);
  expect(accepts(roleChangedResponse, { userId: uuid, role: "owner", changed: true })).toBe(false);
});
