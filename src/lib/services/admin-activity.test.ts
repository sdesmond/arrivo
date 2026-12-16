// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  db: {},
  page: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
  record: vi.fn(),
  schedule: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/db", () => ({ db: mocks.db }));
vi.mock("@/lib/activity-queries", async (original) => ({
  ...(await original<typeof import("@/lib/activity-queries")>()),
  readActivityPage: mocks.page,
}));
vi.mock("@/lib/activity-retention", () => ({
  readActivityRetention: mocks.read,
  saveActivityRetention: mocks.save,
}));
vi.mock("@/lib/activity", () => ({ recordActivity: mocks.record }));
vi.mock("@/lib/activity-maintenance", () => ({ scheduleActivityMaintenance: mocks.schedule }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));

import { encodeActivityCursor } from "@/lib/activity-queries";
import { errorResponse } from "@/lib/api/errors";
import { RequestDeadlineError } from "./request-deadline-error";
import { readActivityAsAdmin, readActivityRetentionAsAdmin, saveActivityRetentionAsAdmin } from "./admin-activity";

const actor = { userId: "admin", sessionVersion: 3 };
const identity = { id: "admin", username: "alice" };
const input = { days: 30 as const, expectedDays: 90 as const };
const checkedAt = "2026-10-26T12:00:00.000Z";
const cursor = encodeActivityCursor(new Date(checkedAt), "22222222-2222-4222-8222-222222222222");

afterEach(() => vi.restoreAllMocks());
beforeEach(() => vi.resetAllMocks());

async function expectApiError(operation: Promise<unknown>, status: number, error: Record<string, unknown>) {
  const response = await operation.then(() => {
    throw new Error("Expected an API failure");
  }, errorResponse);
  expect(response.status).toBe(status);
  expect((await response.json()).error).toMatchObject(error);
}

it.each([{ nextCursor: cursor }, { invalidRange: true }])("passes through page fields %j", async (extra) => {
  const page = { events: [], actors: [], loadedAt: checkedAt, ...extra };
  const query = { type: "sign_in" as const, cursor };
  mocks.page.mockResolvedValue({ ...page, status: "ok" });
  await expect(readActivityAsAdmin(actor, query)).resolves.toEqual(page);
  expect(mocks.page).toHaveBeenCalledWith(mocks.db, actor.userId, query);
});

it.each(["bad", cursor + "="])("rejects malformed or noncanonical cursor %s", async (badCursor) => {
  await expectApiError(readActivityAsAdmin(actor, { cursor: badCursor }), 422, {
    code: "validation_failed",
  });
  expect(mocks.page).not.toHaveBeenCalled();
});

it("returns the current retention inspection", async () => {
  const inspection = { days: 90, expired: true, checkedAt };
  mocks.read.mockResolvedValue({ ...inspection, status: "ok" });
  await expect(readActivityRetentionAsAdmin(actor)).resolves.toEqual(inspection);
  expect(mocks.read).toHaveBeenCalledWith(mocks.db, actor.userId);
});

it.each([
  ["activity", mocks.page, () => readActivityAsAdmin(actor, {})],
  ["retention", mocks.read, () => readActivityRetentionAsAdmin(actor)],
] as const)("maps %s read denial and store failure", async (_name, store, read) => {
  store.mockResolvedValueOnce({ status: "forbidden" }).mockRejectedValueOnce(new Error("private"));
  await expectApiError(read(), 403, { code: "forbidden" });
  await expectApiError(read(), 503, { code: "activity_unavailable" });
});

it("maps an unavailable retention read", async () => {
  mocks.read.mockResolvedValue({ status: "unavailable" });
  await expectApiError(readActivityRetentionAsAdmin(actor), 503, { code: "activity_unavailable" });
});

it.each([true, false])("schedules maintenance on successful save when changed is %s", async (changed) => {
  const days = changed ? 30 : 90;
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  mocks.save.mockResolvedValue({ status: "ok", days, changed, actor: identity });
  mocks.revalidate.mockImplementation(() => {
    throw new Error("cache");
  });
  await expect(saveActivityRetentionAsAdmin(actor, { ...input, days })).resolves.toEqual({ days });
  expect(mocks.save).toHaveBeenCalledWith(mocks.db, { id: "admin", sessionVersion: 3 }, days, 90);
  expect(mocks.schedule).toHaveBeenCalledOnce();
  expect(mocks.revalidate).toHaveBeenCalledWith("/admin/activity");
  expect(warn).toHaveBeenCalledOnce();
  if (changed) {
    expect(mocks.record).toHaveBeenCalledExactlyOnceWith({ type: "retention_changed", actor: identity });
    expect(mocks.record.mock.invocationCallOrder[0]).toBeGreaterThan(mocks.save.mock.invocationCallOrder[0]);
  } else {
    expect(mocks.record).not.toHaveBeenCalled();
  }
});

it.each([
  ["stale", 409, { code: "conflict", stale: true }],
  ["forbidden", 403, { code: "forbidden" }],
  ["app-unavailable", 503, { code: "app_unavailable" }],
  ["invalid", 422, { code: "validation_failed" }],
  ["failure", 503, { code: "activity_unavailable" }],
] as const)("maps %s save outcome without side effects", async (status, responseStatus, error) => {
  if (status === "failure") mocks.save.mockRejectedValue(new Error("private"));
  else mocks.save.mockResolvedValue({ status });
  await expectApiError(saveActivityRetentionAsAdmin(actor, input), responseStatus, error);
  expect(mocks.record).not.toHaveBeenCalled();
  expect(mocks.schedule).not.toHaveBeenCalled();
  expect(mocks.revalidate).not.toHaveBeenCalled();
});

it("lets a request deadline through instead of reporting the activity log unavailable", async () => {
  mocks.save.mockRejectedValue(new RequestDeadlineError());
  await expect(saveActivityRetentionAsAdmin(actor, input)).rejects.toBeInstanceOf(RequestDeadlineError);
  expect(mocks.record).not.toHaveBeenCalled();
  expect(mocks.schedule).not.toHaveBeenCalled();
});
