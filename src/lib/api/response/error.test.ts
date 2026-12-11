// @vitest-environment node
import { expect, it, vi } from "vitest";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { ApiError, errorResponse } from "../errors";
import { TripForbiddenError, TripNotFoundError } from "@/lib/services/trip-access";
import { ConfirmationRequiredError } from "@/lib/services/confirmation-required-error";
import { errorResponseSchema } from "./error";

async function envelope(error: unknown) {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  return errorResponse(error).json();
}

it.each([
  ["plain", new ApiError({ status: 400, code: "bad_request", message: "No." })],
  ["fields", new ApiError({ status: 422, code: "validation_failed", message: "Check.", fields: { name: ["Bad."] } })],
  [
    "policy",
    new ApiError({ status: 422, code: "validation_failed", message: "Weak.", policy: DEFAULT_PASSWORD_POLICY }),
  ],
  ["stale", new ApiError({ status: 409, code: "conflict", message: "Stale.", stale: true })],
  ["role", new TripForbiddenError("editor")],
  ["not found", new TripNotFoundError()],
  ["confirmation", new ConfirmationRequiredError("Confirm.")],
  ["unexpected", new Error("boom")],
])("matches errorResponse for %s", async (_label, error) => {
  expect(errorResponseSchema.schema.safeParse(await envelope(error)).success).toBe(true);
});

it("rejects an extra envelope field", () => {
  expect(errorResponseSchema.schema.safeParse({ error: { code: "x", message: "y", detail: "z" } }).success).toBe(false);
});
