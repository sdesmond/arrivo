import "server-only";
import { z } from "zod";
import type { Note, TripNote, TripNoteOrder } from "@/data/types";
import { defineResponse } from "./define-response";

/** A day note as `dbNoteToType` maps it. */
export const noteResponse = defineResponse<Note>()("Note", {
  id: z.uuid(),
  version: z.number().int().min(1),
  tripDayId: z.uuid(),
  position: z.number().int(),
  content: z.string(),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime().optional(),
});

/** A trip note as `dbTripNoteToType` maps it. */
export const tripNoteResponse = defineResponse<TripNote>()("TripNote", {
  id: z.uuid(),
  version: z.number().int().min(1),
  tripId: z.uuid(),
  position: z.number().int(),
  title: z.string().optional(),
  body: z.string().optional(),
  createdAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime().optional(),
});

/** What `PUT /api/v1/trips/:tripId/notes/order` sends: the complete order as stored. */
export const tripNoteOrderResponse = defineResponse<TripNoteOrder>()("TripNoteOrder", {
  tripId: z.uuid(),
  noteIds: z.array(z.uuid()),
});
