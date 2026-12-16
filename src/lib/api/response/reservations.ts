import "server-only";
import { z } from "zod";
import type { Document, Expense, Reservation } from "@/data/types";
import { defineResponse } from "./define-response";
import { documentResponse } from "./documents";
import { expenseResponse } from "./expenses";

/**
 * A reservation as `dbReservationToType` maps it. Create and update send the row alone; the read endpoints add its
 * `documents` and, for editors and managers, its latest `expense`.
 */
export const reservationResponse = defineResponse<Reservation>()("Reservation", {
  id: z.uuid(),
  version: z.number().int().min(1),
  tripId: z.uuid(),
  type: z.enum(["flight", "train", "bus", "ferry", "rental-car", "lodging", "cruise", "other"]),
  provider: z.string(),
  startAt: z.iso.datetime().optional(),
  endAt: z.iso.datetime().optional(),
  startAddress: z.string().optional(),
  startLocationName: z.string().optional(),
  startLocationLat: z.number().optional(),
  startLocationLng: z.number().optional(),
  endAddress: z.string().optional(),
  endLocationName: z.string().optional(),
  endLocationLat: z.number().optional(),
  endLocationLng: z.number().optional(),
  expense: (expenseResponse.schema as z.ZodType<Expense>).optional(),
  confirmationCode: z.string().optional(),
  serviceNumber: z.string().optional(),
  notes: z.string().optional(),
  documents: z.array(documentResponse.schema as z.ZodType<Document>).optional(),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime().optional(),
});

/** What `GET /api/v1/trips/:tripId/reservations` sends. */
export const reservationListResponse = defineResponse<{ reservations: Reservation[] }>()("ReservationList", {
  reservations: z.array(reservationResponse.schema as z.ZodType<Reservation>),
});
