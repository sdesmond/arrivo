import { expect, it } from "vitest";
import {
  createExpense,
  deleteExpense,
  listExpenses,
  listExpensesInRange,
  recalculateExpenses,
  updateExpense,
} from "./expenses";

const id = "123e4567-e89b-12d3-a456-426614174000";
const base = { id, category: "food", amount: 12.5, currency: "EUR", date: "2026-08-01" };

it("defines trip expense endpoints and normalizes IDs", () => {
  expect(listExpenses.path).toBe("/api/v1/trips/:tripId/expenses");
  expect(listExpenses.method).toBe("GET");
  expect(createExpense.method).toBe("POST");
  expect(createExpense.params.parse({ tripId: id.toUpperCase() })).toEqual({ tripId: id });
  expect(createExpense.body.parse({ ...base, id: id.toUpperCase(), eventId: id.toUpperCase() })).toMatchObject({
    id,
    eventId: id,
  });
});

it("accepts valid bodies including whole-cent float amounts and one link", () => {
  for (const body of [base, { ...base, amount: 0.07 }, { ...base, amount: 50000 }, { ...base, note: null }])
    expect(createExpense.body.safeParse(body).success).toBe(true);
  expect(createExpense.body.safeParse({ ...base, reservationId: id }).success).toBe(true);
});

it("rejects invalid fields", () => {
  const withoutId = { ...base, id: undefined };
  for (const body of [
    withoutId,
    { ...base, id: "nope" },
    { ...base, category: "teleport" },
    { ...base, category: undefined },
    { ...base, amount: 0 },
    { ...base, amount: -1 },
    { ...base, amount: 50000.01 },
    { ...base, amount: 1.234 },
    { ...base, amount: 1e-9 },
    { ...base, amount: 0.001 },
    { ...base, currency: "ZZZ" },
    { ...base, amount: "12" },
    { ...base, currency: "  " },
    { ...base, date: "2026-02-30" },
    { ...base, date: undefined },
    { ...base, note: "x".repeat(501) },
    { ...base, extra: true },
    { ...base, eventId: id, reservationId: id },
  ])
    expect(createExpense.body.safeParse(body).success).toBe(false);
});

it("explains the shared validation failures", () => {
  const messages = (body: unknown) =>
    createExpense.body.safeParse(body).error?.issues.map((issue) => issue.message) ?? [];
  expect(messages({ ...base, category: "x" })).toContain("Expense category is required.");
  expect(messages({ ...base, amount: 0 })).toContain("Amount must be greater than 0.");
  expect(messages({ ...base, amount: 1e-9 })).toContain("Amount must be at least 0.01.");
  expect(messages({ ...base, currency: "ZZZ" })).toContain("Unsupported currency.");
  expect(messages({ ...base, amount: 60000 })).toContain("Amount must be 50,000 or less.");
  expect(messages({ ...base, amount: 1.001 })).toContain("Amount must have at most 2 decimal places.");
  expect(messages({ ...base, date: "bad" })).toContain("Date is required.");
  expect(messages({ ...base, note: "x".repeat(501) })).toContain("Note must be 500 characters or fewer.");
  expect(messages({ ...base, eventId: id, reservationId: id })).toContain(
    "Expense cannot be linked to both an event and a reservation."
  );
});

it("defines the expense patch and delete endpoints", () => {
  expect(updateExpense.method).toBe("PATCH");
  expect(updateExpense.path).toBe("/api/v1/expenses/:expenseId");
  expect(updateExpense.params.parse({ expenseId: id.toUpperCase() })).toEqual({ expenseId: id });
  expect(deleteExpense.method).toBe("DELETE");
  expect(deleteExpense.status).toBe(204);
  expect(deleteExpense.body.safeParse({}).success).toBe(true);
  expect(deleteExpense.body.safeParse({ extra: 1 }).success).toBe(false);
});

it("accepts partial patches with nullable note and links", () => {
  for (const body of [
    {},
    { note: null },
    { eventId: null, reservationId: null },
    { amount: 5, currency: "usd", date: "2026-08-02", category: "misc" },
    { eventId: id.toUpperCase() },
  ])
    expect(updateExpense.body.safeParse(body).success).toBe(true);
  expect(updateExpense.body.parse({ eventId: id.toUpperCase() })).toEqual({ eventId: id });
});

it("rejects invalid patches", () => {
  for (const body of [
    { amount: 0 },
    { amount: 1.234 },
    { amount: null },
    { currency: "ZZZ" },
    { currency: null },
    { category: "teleport" },
    { date: "2026-02-30" },
    { note: "x".repeat(501) },
    { id },
    { eventId: id, reservationId: id },
  ])
    expect(updateExpense.body.safeParse(body).success).toBe(false);
});

it("defines a strict empty recalculation request", () => {
  expect(recalculateExpenses.method).toBe("POST");
  expect(recalculateExpenses.path).toBe("/api/v1/trips/:tripId/expenses/recalculate");
  expect(recalculateExpenses.body.safeParse({}).success).toBe(true);
  expect(recalculateExpenses.body.safeParse({ currency: "EUR" }).success).toBe(false);
});

it("reads cross-trip expenses by an inclusive date range", () => {
  expect(listExpensesInRange).toMatchObject({ method: "GET", path: "/api/v1/expenses" });
  for (const range of [
    { startDate: "2026-01-01", endDate: "2026-12-31" },
    { startDate: "2026-02-28", endDate: "2026-02-28" },
  ])
    expect(listExpensesInRange.body.parse(range)).toEqual(range);
});

it.each([
  {},
  { startDate: "2026-01-01" },
  { endDate: "2026-12-31" },
  { startDate: "2026-1-1", endDate: "2026-12-31" },
  { startDate: "2026-02-30", endDate: "2026-12-31" },
  { startDate: "2026-01-01", endDate: "tomorrow" },
  { startDate: "2026-12-31", endDate: "2026-01-01" },
  { startDate: "2026-01-01", endDate: "2026-12-31", extra: "x" },
])("rejects range %j", (range) => {
  expect(listExpensesInRange.body.safeParse(range).success).toBe(false);
});
