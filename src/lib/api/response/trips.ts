import "server-only";
import { z } from "zod";
import type {
  Checklist,
  Collaborator,
  DayItinerary,
  Document,
  Expense,
  ItineraryNote,
  PackingItem,
  Reservation,
  Trip,
  TripDetailPayload,
  TripEvent,
  TripListEntry,
  TripNote,
  TripPackingList,
} from "@/data/types";
import { checklistResponse } from "./checklists";
import { defineResponse, OMIT } from "./define-response";
import { documentResponse } from "./documents";
import { tripEventDetailResponse } from "./events";
import { expenseResponse, tripResponse } from "./expenses";
import { tripNoteResponse } from "./notes";
import { packingItemResponse, packingListResponse } from "./packing";
import { reservationResponse } from "./reservations";

const role = z.enum(["manager", "editor", "viewer"]);
const documents = z.array(documentResponse.schema as z.ZodType<Document>);
const tripEvent = tripEventDetailResponse.schema as z.ZodType<TripEvent>;

/** A collaborator other than the caller, as `dbCollabToType` maps it. */
export const collaboratorResponse = defineResponse<Collaborator>()("Collaborator", {
  id: z.uuid(),
  name: z.string(),
  username: z.string().optional(),
  image: z.string().optional(),
  initials: z.string(),
  role,
  isCreator: z.boolean(),
  tint: OMIT,
  tintBg: z.string().optional(),
  tintFg: z.string().optional(),
});
const collaborators = z.array(collaboratorResponse.schema as z.ZodType<Collaborator>);

const itineraryNoteResponse = defineResponse<ItineraryNote>()("ItineraryNote", {
  id: z.uuid(),
  content: z.string(),
  position: z.number().int(),
});

const dayItineraryResponse = defineResponse<DayItinerary>()("DayItinerary", {
  id: z.uuid(),
  tripId: OMIT,
  dayNumber: z.number().int(),
  date: z.iso.date().optional(),
  label: z.string(),
  subtitle: z.string().optional(),
  today: OMIT,
  weather: z.string().optional(),
  travelSummary: z.string().optional(),
  events: z.array(tripEvent),
  notes: z.array(itineraryNoteResponse.schema as z.ZodType<ItineraryNote>),
  checklists: z.array(checklistResponse.schema as z.ZodType<Checklist>),
});

/** A trip in the list: the row plus what `listTripsForUser` adds (the caller's role, packing progress, documents, others). */
const listedTripResponse = defineResponse<Trip>()("ListedTrip", {
  id: z.uuid(),
  version: z.number().int().min(1),
  status: z.enum(["upcoming", "active", "past"]),
  name: z.string(),
  tags: z.array(z.string()).optional(),
  transitMode: z.enum(["walk", "drive", "transit"]).nullable().optional(),
  packingProgress: z.strictObject({ checked: z.number().int().min(0), total: z.number().int().min(0) }).optional(),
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
  collaborators,
  docs: documents,
  createdAt: OMIT,
  updatedAt: OMIT,
  accessRole: role,
});

const listEntryResponse = defineResponse<TripListEntry>()("TripListEntry", {
  trip: listedTripResponse.schema as z.ZodType<Trip>,
  todayEvents: z.array(tripEvent),
  summaryEvents: z.array(tripEvent),
});

/** What `GET /api/v1/trips` sends: every trip the caller can see. */
export const tripListResponse = defineResponse<{ trips: TripListEntry[] }>()("TripList", {
  trips: z.array(listEntryResponse.schema as z.ZodType<TripListEntry>),
});

/** What `GET /api/v1/trips/:tripId` sends: the whole trip in one snapshot. */
export const tripDetailResponse = defineResponse<TripDetailPayload>()("TripDetail", {
  trip: tripResponse.schema as z.ZodType<Trip>,
  days: z.array(dayItineraryResponse.schema as z.ZodType<DayItinerary>),
  unscheduledEvents: z.array(tripEvent),
  docs: documents,
  collaborators,
  packingItems: z.array(packingItemResponse.schema as z.ZodType<PackingItem>),
  packingLists: z.array(packingListResponse.schema as z.ZodType<TripPackingList>),
  reservations: z.array(reservationResponse.schema as z.ZodType<Reservation>),
  expenses: z.array(expenseResponse.schema as z.ZodType<Expense>),
  notes: z.array(tripNoteResponse.schema as z.ZodType<TripNote>),
  accessRole: role,
});
