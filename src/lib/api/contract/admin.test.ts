// @vitest-environment node
import { describe, expect, it } from "vitest";
import { deleteAdminAccount, getOverviewMetric, OVERVIEW_METRICS, previewAdminDeletion } from "./admin";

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
