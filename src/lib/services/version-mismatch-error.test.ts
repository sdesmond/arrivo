import { describe, expect, it } from "vitest";
import { assertRowVersion, VersionMismatchError } from "./version-mismatch-error";

describe("assertRowVersion", () => {
  it("passes when no version was expected", () => {
    expect(() => assertRowVersion(3, undefined, "day")).not.toThrow();
  });

  it("passes when the stored version matches", () => {
    expect(() => assertRowVersion(3, 3, "day")).not.toThrow();
  });

  it("throws a VersionMismatchError naming the noun when the versions differ", () => {
    expect(() => assertRowVersion(4, 3, "packing list")).toThrow(VersionMismatchError);
    expect(() => assertRowVersion(4, 3, "packing list")).toThrow("This packing list changed since it was loaded.");
  });
});
