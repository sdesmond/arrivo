// @vitest-environment node
import { describe, expect, it } from "vitest";
import { compareText } from "./account-deletion-core";

describe("compareText", () => {
  it("orders by code unit, not locale, and treats equal strings as equal", () => {
    expect(compareText("B", "a")).toBe(-1);
    expect(compareText("b", "a")).toBe(1);
    expect(compareText("same", "same")).toBe(0);
  });
});
