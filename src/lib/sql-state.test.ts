// @vitest-environment node
import { describe, expect, it } from "vitest";
import { hasSqlState, isRetryableTransactionError } from "./sql-state";

/** An error whose SQLSTATE sits `depth` causes below the one thrown. */
function wrapped(code: string, depth: number): unknown {
  let error: unknown = { code };
  for (let i = 0; i < depth; i++) error = new Error("wrapped", { cause: error });
  return error;
}

describe("hasSqlState", () => {
  it.each([0, 1, 4])("finds the code %i causes deep", (depth) => {
    expect(hasSqlState(wrapped("23505", depth), "23505")).toBe(true);
  });

  it("stops after five links", () => {
    expect(hasSqlState(wrapped("23505", 5), "23505")).toBe(false);
  });

  it("accepts a set of codes", () => {
    expect(hasSqlState(wrapped("23503", 1), new Set(["23505", "23503"]))).toBe(true);
  });

  it.each([wrapped("57014", 1), { code: 23505 }, new Error("boom"), "23505", null, undefined])(
    "refuses %j",
    (error) => {
      expect(hasSqlState(error, "23505")).toBe(false);
    }
  );
});

describe("isRetryableTransactionError", () => {
  it.each(["40P01", "40001"])("retries %s", (code) => {
    expect(isRetryableTransactionError(wrapped(code, 2))).toBe(true);
  });

  it("does not retry another failure", () => {
    expect(isRetryableTransactionError(wrapped("23505", 0))).toBe(false);
  });
});
