// @vitest-environment node
import { describe, expect, it } from "vitest";
import { getOverviewMetric, OVERVIEW_METRICS } from "./admin";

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
