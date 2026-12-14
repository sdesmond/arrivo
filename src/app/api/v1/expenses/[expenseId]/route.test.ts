import { expect, it, vi } from "vitest";
const { update, remove, apiRoute } = vi.hoisted(() => ({
  update: vi.fn(),
  remove: vi.fn(),
  apiRoute: vi.fn((...args: [unknown, (input: unknown) => unknown, unknown?]) => args[1]),
}));
vi.mock("@/lib/services/expenses", () => ({ updateExpense: update, deleteExpense: remove }));
vi.mock("@/lib/api/route", () => ({ apiRoute }));
import { DELETE, PATCH } from "./route";
import { deleteExpense, updateExpense } from "@/lib/api/contract/expenses";
import { expenseWithConversionResponse } from "@/lib/api/response/expenses";

it("registers idempotent PATCH and DELETE and forwards their inputs", async () => {
  expect(apiRoute.mock.calls[0][0]).toBe(updateExpense);
  expect(apiRoute.mock.calls[0][2]).toEqual({ idempotent: {}, ifMatch: true, response: expenseWithConversionResponse });
  expect(apiRoute.mock.calls[1][0]).toBe(deleteExpense);
  const input = {
    actor: { userId: "user" },
    params: { expenseId: "expense" },
    body: { note: null },
    replay: { key: "retry" },
  };
  await (PATCH as unknown as (input: unknown) => Promise<unknown>)(input);
  await (DELETE as unknown as (input: unknown) => Promise<unknown>)(input);
  expect(update).toHaveBeenCalledWith(input.actor, "expense", input.body, input.replay, undefined);
  expect(remove).toHaveBeenCalledWith(input.actor, "expense", input.body, undefined);
});

it("forwards expectedVersion from If-Match to the update and delete services", async () => {
  const actor = { userId: "user" };
  const input = { actor, params: { expenseId: "expense" }, body: {}, expectedVersion: 4 };
  await (PATCH as unknown as (input: unknown) => Promise<unknown>)(input);
  expect(update).toHaveBeenLastCalledWith(actor, "expense", {}, undefined, 4);
  await (DELETE as unknown as (input: unknown) => Promise<unknown>)(input);
  expect(remove).toHaveBeenLastCalledWith(actor, "expense", {}, 4);
});

it("opts DELETE into If-Match", () => {
  expect(apiRoute.mock.calls.find((call) => call[0] === deleteExpense)?.[2]).toEqual({ ifMatch: true });
});
