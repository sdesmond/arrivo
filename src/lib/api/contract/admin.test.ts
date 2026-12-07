// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  addAdminUser,
  changeUserRole,
  checkUsernameAvailability,
  deleteAdminAccount,
  getActivity,
  getActivityRetention,
  putActivityRetention,
  getOverviewMetric,
  getPasswordPolicy,
  getSetupLinkTarget,
  getUpdateStatus,
  issuePasswordReset,
  regenerateSetupLink,
  OVERVIEW_METRICS,
  previewAdminDeletion,
  saveMfaPolicy,
  saveUserMfaRequirement,
  savePasswordPolicy,
} from "./admin";

describe("previewAdminDeletion", () => {
  it("is a GET on the deletion path with an empty body and a uuid id", () => {
    expect(previewAdminDeletion).toMatchObject({ method: "GET", path: "/api/v1/admin/users/:id/deletion" });
    expect(previewAdminDeletion.body.parse({})).toEqual({});
    const id = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";
    expect(previewAdminDeletion.params.parse({ id })).toEqual({ id });
    expect(() => previewAdminDeletion.params.parse({ id: "nope" })).toThrow();
  });
});

describe("deleteAdminAccount", () => {
  it("is a POST on the delete path taking only a non-empty string fingerprint", () => {
    expect(deleteAdminAccount).toMatchObject({ method: "POST", path: "/api/v1/admin/users/:id/delete" });
    expect(deleteAdminAccount.body.parse({ fingerprint: "abc" })).toEqual({ fingerprint: "abc" });
    expect(() => deleteAdminAccount.body.parse({})).toThrow();
    expect(() => deleteAdminAccount.body.parse({ fingerprint: "" })).toThrow();
    expect(() => deleteAdminAccount.body.parse({ fingerprint: 5 })).toThrow();
    expect(() => deleteAdminAccount.body.parse({ fingerprint: "abc", extra: 1 })).toThrow();
    expect(() => deleteAdminAccount.params.parse({ id: "nope" })).toThrow();
  });
});

describe("getOverviewMetric", () => {
  it("is a GET on the metric path with an empty body", () => {
    expect(getOverviewMetric).toMatchObject({ method: "GET", path: "/api/v1/admin/overview/:metric" });
    expect(getOverviewMetric.body.parse({})).toEqual({});
    expect(() => getOverviewMetric.body.parse({ extra: "x" })).toThrow();
  });

  it("lists the eleven metrics the Overview shows", () => {
    expect(OVERVIEW_METRICS).toEqual([
      "version",
      "database",
      "storage",
      "upload-bytes",
      "users",
      "admins",
      "pending",
      "trips",
      "documents",
      "failed-sign-ins",
      "admin-actions",
    ]);
  });

  it("accepts any string as the metric so an unknown one is a 404, not a 422", () => {
    expect(getOverviewMetric.params.parse({ metric: "bogus" })).toEqual({ metric: "bogus" });
  });
});

describe("password policy endpoints", () => {
  it("reads with a GET and an empty body", () => {
    expect(getPasswordPolicy).toMatchObject({ method: "GET", path: "/api/v1/admin/security/password-policy" });
    expect(getPasswordPolicy.body.parse({})).toEqual({});
    expect(() => getPasswordPolicy.body.parse({ extra: 1 })).toThrow();
  });

  it("saves with a PUT taking only policy and expected, validated by the store", () => {
    expect(savePasswordPolicy).toMatchObject({ method: "PUT", path: "/api/v1/admin/security/password-policy" });
    expect(savePasswordPolicy.body.parse({ policy: { minLength: 1 }, expected: "x" })).toEqual({
      policy: { minLength: 1 },
      expected: "x",
    });
    expect(() => savePasswordPolicy.body.parse({ policy: 1, expected: 2, extra: 3 })).toThrow();
  });
});

describe("saveMfaPolicy", () => {
  it("is a PUT taking two booleans and nothing else", () => {
    expect(saveMfaPolicy).toMatchObject({ method: "PUT", path: "/api/v1/admin/security/mfa-policy" });
    expect(saveMfaPolicy.body.parse({ required: true, expected: false })).toEqual({ required: true, expected: false });
    expect(() => saveMfaPolicy.body.parse({ required: "yes", expected: false })).toThrow();
    expect(() => saveMfaPolicy.body.parse({ required: true })).toThrow();
    expect(() => saveMfaPolicy.body.parse({ required: true, expected: false, extra: 1 })).toThrow();
  });
});

describe("activity endpoints", () => {
  it("accepts optional UUID, event type, ISO instants and cursor on a GET", () => {
    const filter = {
      actorId: "22222222-2222-4222-8222-222222222222",
      type: "sign_in",
      from: "2026-10-28T00:00:00-06:00",
      to: "2026-10-27T00:00:00.123Z",
      cursor: "abc",
    };
    expect(getActivity).toMatchObject({ method: "GET", path: "/api/v1/admin/activity" });
    expect(getActivity.body.parse({})).toEqual({});
    expect(getActivity.body.parse(filter)).toEqual(filter);
  });

  it.each([
    { actorId: "alice" },
    { type: "unknown" },
    { from: "2026-10-26" },
    { to: "today" },
    { from: "2026-10-26T00:00:00.1234Z" },
    { to: "2026-10-26T00:00:00.1234-06:00" },
    { cursor: "" },
    { actor: "alice" },
  ])("rejects malformed query %j", (query) => expect(getActivity.body.safeParse(query).success).toBe(false));

  it("reads retention with a GET and saves with a PUT taking both supported numeric values", () => {
    expect(getActivityRetention).toMatchObject({ method: "GET", path: "/api/v1/admin/activity/retention" });
    expect(getActivityRetention.body.parse({})).toEqual({});
    expect(putActivityRetention).toMatchObject({ method: "PUT", path: getActivityRetention.path });
    for (const days of [30, 90, 180, 365]) {
      expect(putActivityRetention.body.parse({ days, expectedDays: days })).toEqual({ days, expectedDays: days });
    }
  });

  it.each([
    { days: 31, expectedDays: 90 },
    { days: 30, expectedDays: "90" },
    { days: 30 },
    { days: 30, expectedDays: 90, extra: true },
  ])("rejects invalid retention input %j", (body) =>
    expect(putActivityRetention.body.safeParse(body).success).toBe(false)
  );
});

describe("checkUsernameAvailability", () => {
  it("is a GET on the availability path taking a non-empty username", () => {
    expect(checkUsernameAvailability).toMatchObject({ method: "GET", path: "/api/v1/admin/users/availability" });
    expect(checkUsernameAvailability.body.parse({ username: " Alex.Q " })).toEqual({ username: " Alex.Q " });
    expect(() => checkUsernameAvailability.body.parse({})).toThrow();
    expect(() => checkUsernameAvailability.body.parse({ username: "" })).toThrow();
    expect(() => checkUsernameAvailability.body.parse({ username: "a", extra: 1 })).toThrow();
  });
});

describe("addAdminUser", () => {
  it("is a POST on the users path taking only a username string", () => {
    expect(addAdminUser).toMatchObject({ method: "POST", path: "/api/v1/admin/users" });
    expect(addAdminUser.body.parse({ username: "alex.q" })).toEqual({ username: "alex.q" });
    expect(() => addAdminUser.body.parse({})).toThrow();
    expect(() => addAdminUser.body.parse({ username: 5 })).toThrow();
    expect(() => addAdminUser.body.parse({ username: "a", extra: 1 })).toThrow();
  });
});

describe("changeUserRole", () => {
  it("is a PUT on the role path with a uuid id and a strict role string", () => {
    expect(changeUserRole).toMatchObject({ method: "PUT", path: "/api/v1/admin/users/:id/role" });
    expect(changeUserRole.params.parse({ id: "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f" })).toBeTruthy();
    expect(() => changeUserRole.params.parse({ id: "nope" })).toThrow();
    expect(changeUserRole.body.parse({ role: "owner" })).toEqual({ role: "owner" });
    expect(() => changeUserRole.body.parse({})).toThrow();
    expect(() => changeUserRole.body.parse({ role: "admin", extra: 1 })).toThrow();
  });
});

describe("saveUserMfaRequirement", () => {
  it("is a PUT on the mfa-requirement path taking two booleans and nothing else", () => {
    expect(saveUserMfaRequirement).toMatchObject({ method: "PUT", path: "/api/v1/admin/users/:id/mfa-requirement" });
    expect(() => saveUserMfaRequirement.params.parse({ id: "nope" })).toThrow();
    expect(saveUserMfaRequirement.body.parse({ required: true, expected: false })).toEqual({
      required: true,
      expected: false,
    });
    expect(() => saveUserMfaRequirement.body.parse({ required: "yes", expected: false })).toThrow();
    expect(() => saveUserMfaRequirement.body.parse({ required: true, expected: false, extra: 1 })).toThrow();
  });
});

describe("setup-link and password-reset endpoints", () => {
  const id = "0b0f6e0e-3a5d-4c1c-9f6e-0a1b2c3d4e5f";
  it.each([
    [issuePasswordReset, "POST", "/api/v1/admin/users/:id/password-reset"],
    [regenerateSetupLink, "POST", "/api/v1/admin/users/:id/setup-link"],
    [getSetupLinkTarget, "GET", "/api/v1/admin/users/:id/setup-link"],
  ] as const)("%# is a %s on %s with an empty body and a uuid id", (endpoint, method, path) => {
    expect(endpoint).toMatchObject({ method, path });
    expect(endpoint.body.parse({})).toEqual({});
    expect(() => endpoint.body.parse({ extra: 1 })).toThrow();
    expect(endpoint.params.parse({ id })).toEqual({ id });
    expect(() => endpoint.params.parse({ id: "nope" })).toThrow();
  });
});

describe("getUpdateStatus", () => {
  it("is a GET on the update status path with empty strict inputs", () => {
    expect(getUpdateStatus).toMatchObject({ method: "GET", path: "/api/v1/admin/update-status" });
    expect(getUpdateStatus.params.parse({})).toEqual({});
    expect(getUpdateStatus.body.parse({})).toEqual({});
    expect(() => getUpdateStatus.body.parse({ extra: 1 })).toThrow();
  });
});
