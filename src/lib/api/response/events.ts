import "server-only";
import { z } from "zod";
import type { Document, Expense, TripEvent } from "@/data/types";
import { defineResponse, OMIT } from "./define-response";
import { documentResponse } from "./documents";
import { expenseResponse } from "./expenses";

/** What `PATCH /api/v1/events/:eventId` sends: the mapped row. The nested and derived fields are never filled. */
export const eventResponse = defineResponse<TripEvent>()("TripEvent", {
  version: z.number().int().min(1),
  id: z.uuid(),
  tripId: z.uuid().optional(),
  dayId: z.uuid().optional(),
  name: z.string(),
  note: z.string().optional(),
  startAt: z.iso.datetime().optional(),
  endAt: z.iso.datetime().optional(),
  displacedDate: z.iso.date().optional(),
  location: OMIT,
  locationName: z.string().optional(),
  locationAddress: z.string().optional(),
  locationLat: z.number().optional(),
  locationLng: z.number().optional(),
  expense: OMIT,
  confirmationNumber: z.string().optional(),
  docs: OMIT,
  position: z.number().int(),
  linkedReservationId: OMIT,
  reservationType: OMIT,
  createdAt: OMIT,
  updatedAt: OMIT,
});

/**
 * An event inside a trip snapshot or list entry. Besides stored events (the mapped row plus its `expense` for editors
 * and managers and its `docs`) it covers events derived from reservations: their id is `linked-<reservation id>` with an optional
 * `-start` or `-end` suffix (none for a same-day reservation), and they carry `linkedReservationId` and `reservationType`.
 */
export const tripEventDetailResponse = defineResponse<TripEvent>()("TripEventDetail", {
  version: z.number().int().min(1),
  id: z.string(),
  tripId: z.uuid().optional(),
  dayId: z.uuid().optional(),
  name: z.string(),
  note: z.string().optional(),
  startAt: z.iso.datetime().optional(),
  endAt: z.iso.datetime().optional(),
  displacedDate: z.iso.date().optional(),
  location: OMIT,
  locationName: z.string().optional(),
  locationAddress: z.string().optional(),
  locationLat: z.number().optional(),
  locationLng: z.number().optional(),
  expense: (expenseResponse.schema as z.ZodType<Expense>).optional(),
  confirmationNumber: z.string().optional(),
  docs: z.array(documentResponse.schema as z.ZodType<Document>).optional(),
  position: z.number().int(),
  linkedReservationId: z.uuid().optional(),
  reservationType: z.enum(["flight", "train", "bus", "ferry", "rental-car", "lodging", "cruise", "other"]).optional(),
  createdAt: OMIT,
  updatedAt: OMIT,
});
