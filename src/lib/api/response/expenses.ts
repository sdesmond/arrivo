import "server-only";
import { z } from "zod";
import type { CrossTripExpenses, Expense, Trip } from "@/data/types";
import { defineResponse, OMIT } from "./define-response";

const expense = defineResponse<Expense>()("Expense", {
  id: z.uuid(),
  version: z.number().int().min(1),
  tripId: z.uuid(),
  eventId: z.uuid().optional(),
  reservationId: z.uuid().optional(),
  category: z.enum([
    "food",
    "lodging",
    "transport",
    "activity",
    "sightseeing",
    "gas",
    "groceries",
    "flights",
    "car-rental",
    "shopping",
    "misc",
  ]),
  amount: z.number(),
  currency: z.string(),
  convertedAmountTrip: z.number().optional(),
  conversionRateTrip: z.number().optional(),
  convertedCurrencyTrip: z.string().optional(),
  convertedAmountProfile: z.number().optional(),
  conversionRateProfile: z.number().optional(),
  convertedCurrencyProfile: z.string().optional(),
  date: z.iso.date(),
  note: z.string().optional(),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime().optional(),
});

/** A trip as `listExpensesForUserInRange` maps it: the row plus `dayTotal` when it has days, never the list-only or nested fields. */
const trip = defineResponse<Trip>()("Trip", {
  id: z.uuid(),
  version: z.number().int().min(1),
  status: z.enum(["upcoming", "active", "past"]),
  name: z.string(),
  tags: z.array(z.string()).optional(),
  transitMode: z.enum(["walk", "drive", "transit"]).nullable().optional(),
  packingProgress: OMIT,
  startDate: z.iso.date().optional(),
  endDate: z.iso.date().optional(),
  activeDayNumber: OMIT,
  dayTotal: z.number().int().min(0).optional(),
  inDays: OMIT,
  todayDate: OMIT,
  todayMonth: OMIT,
  coverImageUrl: z.string().optional(),
  coverPhotographer: z.string().optional(),
  coverPhotographerUrl: z.string().optional(),
  destinationName: z.string().optional(),
  destinationCountry: z.string().optional(),
  destinationCountryCode: z.string().optional(),
  notes: z.string().optional(),
  budget: z.strictObject({ currency: z.string(), total: z.number().optional() }).optional(),
  collaborators: OMIT,
  docs: OMIT,
  createdAt: OMIT,
  updatedAt: OMIT,
  accessRole: OMIT,
});

/** What `GET /api/v1/expenses` sends: trips overlapping the range with every expense on them. */
export const crossTripExpensesResponse = defineResponse<CrossTripExpenses>()("CrossTripExpenses", {
  trips: z.array(trip.schema as z.ZodType<Trip>),
  expenses: z.array(expense.schema as z.ZodType<Expense>),
});
