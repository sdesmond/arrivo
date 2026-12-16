// @vitest-environment node
import { expect, it } from "vitest";
import type { expenses, trips } from "@/db/schema";
import { dbExpenseToType, dbTripToType } from "@/lib/db-mappers";
import {
  crossTripExpensesResponse,
  expenseListResponse,
  expenseResponse,
  expenseWithConversionResponse,
  recalculatedResponse,
} from "./expenses";

const tripRow = {
  id: "123e4567-e89b-42d3-a456-426614174001",
  version: 2,
  name: "Rome",
  startDate: "2026-08-01",
  endDate: "2026-08-05",
  coverImageUrl: null,
  coverPhotographer: null,
  coverPhotographerUrl: null,
  destinationName: "Rome",
  destinationCountry: "Italy",
  destinationCountryCode: "IT",
  notes: "Note",
  budgetTotal: "1200.50",
  budgetCurrency: "EUR",
  tags: ["food"],
  transitMode: "walk",
} as unknown as typeof trips.$inferSelect;

const expenseRow = {
  id: "123e4567-e89b-42d3-a456-426614174002",
  version: 1,
  tripId: tripRow.id,
  eventId: null,
  reservationId: null,
  category: "food",
  amount: "12.50",
  currency: "EUR",
  convertedAmountTrip: "13.00",
  conversionRateTrip: "1.04",
  convertedCurrencyTrip: "USD",
  convertedAmountProfile: null,
  conversionRateProfile: null,
  convertedCurrencyProfile: null,
  date: "2026-08-02",
  note: "Lunch",
  createdAt: new Date("2026-08-02T10:00:00.000Z"),
  updatedAt: new Date("2026-08-02T11:00:00.000Z"),
} as unknown as typeof expenses.$inferSelect;

const wire = (value: unknown) => JSON.parse(JSON.stringify(value));

it("matches the mapped trips and expenses, full and sparse", () => {
  const full = { trips: [{ ...dbTripToType(tripRow), dayTotal: 5 }], expenses: [dbExpenseToType(expenseRow)] };
  expect(crossTripExpensesResponse.schema.safeParse(wire(full)).success).toBe(true);
  const sparseTrip = dbTripToType({
    ...tripRow,
    startDate: null,
    endDate: null,
    budgetTotal: null,
    notes: null,
    transitMode: null,
    destinationName: null,
    destinationCountry: null,
    destinationCountryCode: null,
  });
  const sparseExpense = dbExpenseToType({
    ...expenseRow,
    note: null,
    convertedAmountTrip: null,
    conversionRateTrip: null,
    convertedCurrencyTrip: null,
    createdAt: null,
    updatedAt: null,
  } as unknown as typeof expenses.$inferSelect);
  expect(
    crossTripExpensesResponse.schema.safeParse(wire({ trips: [sparseTrip], expenses: [sparseExpense] })).success
  ).toBe(true);
  expect(crossTripExpensesResponse.schema.safeParse({ trips: [], expenses: [] }).success).toBe(true);
});

it("rejects fields the endpoint never sends", () => {
  const trip = wire({ ...dbTripToType(tripRow), dayTotal: 5 });
  for (const extra of ["collaborators", "docs", "accessRole", "packingProgress", "createdAt"]) {
    expect(
      crossTripExpensesResponse.schema.safeParse({ trips: [{ ...trip, [extra]: [] }], expenses: [] }).success
    ).toBe(false);
  }
  expect(
    crossTripExpensesResponse.schema.safeParse({
      trips: [],
      expenses: [{ ...wire(dbExpenseToType(expenseRow)), category: "teleport" }],
    }).success
  ).toBe(false);
});

it("accepts the conversion flag, the expense list and the recalculate result", () => {
  const body = wire(dbExpenseToType(expenseRow));
  expect(expenseWithConversionResponse.schema.safeParse({ ...body, conversionError: true }).success).toBe(true);
  expect(expenseWithConversionResponse.schema.safeParse(body).success).toBe(true);
  expect(expenseWithConversionResponse.schema.safeParse({ ...body, conversionError: false }).success).toBe(false);
  expect(expenseResponse.schema.safeParse({ ...body, conversionError: true }).success).toBe(false);
  expect(expenseListResponse.schema.safeParse({ expenses: [body] }).success).toBe(true);
  expect(expenseListResponse.schema.safeParse({ expenses: [] }).success).toBe(true);
  expect(recalculatedResponse.schema.safeParse({ recalculated: true }).success).toBe(true);
  expect(recalculatedResponse.schema.safeParse({ recalculated: false }).success).toBe(false);
});
