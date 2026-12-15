import "dotenv/config";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import {
  checklistItems,
  collaborators,
  days,
  documents,
  events,
  expenses,
  itineraryChecklists,
  itineraryNotes,
  packingItems,
  reservations,
  trips,
  tripPackingLists,
  users,
} from "../src/db/schema";
import { TRIP_SHAPES, decideDeltaSync, summarize } from "./measure-trip-snapshot.mjs";

type Shape = (typeof TRIP_SHAPES)["typical"];

const WARM_UPS = 1;
const TIMED_REQUESTS = 15;
const CHUNK_SIZE = 500;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name}`);
  return value;
}

function chunks<Item>(items: Item[]): Item[][] {
  const result: Item[][] = [];
  for (let start = 0; start < items.length; start += CHUNK_SIZE) result.push(items.slice(start, start + CHUNK_SIZE));
  return result;
}

const connection = requireEnv("DATABASE_URL");
const client = postgres(connection);
const db = drizzle(client);

async function insertAll<Row>(insert: (rows: Row[]) => PromiseLike<unknown>, rows: Row[]) {
  for (const chunk of chunks(rows)) await insert(chunk);
}

async function seedTrip(ownerId: string, ownerName: string, label: string, shape: Shape): Promise<string> {
  const start = new Date("2027-03-01T00:00:00Z");
  const dateOf = (offset: number) => new Date(start.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
  const [trip] = await db
    .insert(trips)
    .values({
      ownerId,
      name: `Benchmark ${label} trip`,
      startDate: dateOf(0),
      endDate: dateOf(shape.days - 1),
      destinationName: "Lisbon",
      destinationCountry: "Portugal",
      destinationCountryCode: "PT",
      transitMode: "drive",
      budgetCurrency: "USD",
      budgetTotal: "5000",
    })
    .returning({ id: trips.id });
  await db.insert(collaborators).values({
    tripId: trip.id,
    userId: ownerId,
    name: ownerName,
    initials: "BM",
    role: "manager",
    isCreator: true,
  });

  const insertedDays = await db
    .insert(days)
    .values(
      Array.from({ length: shape.days }, (_, index) => ({
        tripId: trip.id,
        dayNumber: index + 1,
        date: dateOf(index),
        label: `Day ${index + 1}`,
        subtitle: `Exploring neighbourhood ${index + 1}`,
        weather: "Sunny, 24 C",
        travelSummary: "20 min drive between stops",
      }))
    )
    .returning({ id: days.id, dayNumber: days.dayNumber });

  const eventRows = insertedDays.flatMap((day) =>
    Array.from({ length: shape.eventsPerDay }, (_, position) => ({
      tripId: trip.id,
      dayId: day.id,
      name: `Stop ${day.dayNumber}.${position + 1}: Museu Nacional de Arte Antiga`,
      note: "Arrive early, buy tickets online, bring a light jacket and water.",
      startAt: new Date(`${dateOf(day.dayNumber - 1)}T${String(8 + (position % 12)).padStart(2, "0")}:00:00Z`),
      endAt: new Date(`${dateOf(day.dayNumber - 1)}T${String(9 + (position % 12)).padStart(2, "0")}:00:00Z`),
      locationName: `Place ${day.dayNumber}-${position}`,
      locationAddress: `Rua das Flores ${position + 1}, 1200-195 Lisboa, Portugal`,
      locationLat: 38.7 + position / 1000,
      locationLng: -9.1 - position / 1000,
      confirmationNumber: `CONF${day.dayNumber}${position}`,
      position,
    }))
  );
  const insertedEvents: { id: string }[] = [];
  for (const chunk of chunks(eventRows)) {
    insertedEvents.push(...(await db.insert(events).values(chunk).returning({ id: events.id })));
  }

  const listId = (
    await db.insert(tripPackingLists).values({ tripId: trip.id, name: "Main bag", position: 0 }).returning({
      id: tripPackingLists.id,
    })
  )[0].id;
  await insertAll(
    (rows) => db.insert(packingItems).values(rows),
    Array.from({ length: shape.packingItems }, (_, position) => ({
      tripId: trip.id,
      listId,
      name: `Packing item number ${position + 1}`,
      done: position % 3 === 0,
      isLabel: false,
      position,
    }))
  );

  const reservationRows = await db
    .insert(reservations)
    .values(
      Array.from({ length: shape.reservations }, (_, index) => ({
        tripId: trip.id,
        type: index % 2 === 0 ? "flight" : "lodging",
        provider: `Provider ${index + 1}`,
        startAt: new Date(`${dateOf(index % shape.days)}T09:00:00Z`),
        endAt: new Date(`${dateOf(index % shape.days)}T17:00:00Z`),
        startAddress: "Aeroporto de Lisboa, Alameda das Comunidades Portuguesas, 1700-111 Lisboa",
        startLocationName: "Lisbon Airport",
        startLocationLat: 38.77,
        startLocationLng: -9.13,
        confirmationCode: `RES${index}XYZ`,
        notes: "Check in online 24 hours before departure.",
      }))
    )
    .returning({ id: reservations.id });

  await insertAll(
    (rows) => db.insert(expenses).values(rows),
    Array.from({ length: shape.expenses }, (_, index) => ({
      tripId: trip.id,
      eventId: insertedEvents[index % insertedEvents.length].id,
      category: index % 2 === 0 ? "food" : "activity",
      amount: (10 + (index % 90)).toString(),
      currency: "EUR",
      convertedAmountProfile: (11 + (index % 90)).toString(),
      date: dateOf(index % shape.days),
      note: "Dinner with the group",
    }))
  );

  await insertAll(
    (rows) => db.insert(documents).values(rows),
    Array.from({ length: shape.documents }, (_, index) => {
      const onReservation = index % 3 === 0;
      return {
        tripId: onReservation ? null : trip.id,
        eventId: null,
        reservationId: onReservation ? reservationRows[index % reservationRows.length].id : null,
        name: `Document ${index + 1}.pdf`,
        kind: "pdf",
        size: "245760",
        url: `/storage/benchmark/${randomUUID()}.pdf`,
      };
    })
  );

  await insertAll(
    (rows) => db.insert(itineraryNotes).values(rows),
    Array.from({ length: shape.dayNotes }, (_, index) => ({
      dayId: insertedDays[index % insertedDays.length].id,
      position: Math.floor(index / insertedDays.length),
      content: "Remember to confirm the table booking and carry cash for the market stalls.",
    }))
  );

  const checklistRows = await db
    .insert(itineraryChecklists)
    .values(
      Array.from({ length: shape.checklists }, (_, index) => ({
        dayId: insertedDays[index % insertedDays.length].id,
        position: Math.floor(index / insertedDays.length),
        title: `Checklist ${index + 1}`,
      }))
    )
    .returning({ id: itineraryChecklists.id });
  await insertAll(
    (rows) => db.insert(checklistItems).values(rows),
    checklistRows.flatMap((checklist, index) =>
      Array.from({ length: shape.checklistItemsPerChecklist }, (_, itemIndex) => ({
        checklistId: checklist.id,
        content: `Checklist ${index + 1} item ${itemIndex + 1}`,
        isChecked: itemIndex % 2 === 0,
      }))
    )
  );

  return trip.id;
}

async function signIn(baseUrl: string, username: string, password: string): Promise<string> {
  const response = await fetch(`${baseUrl}/api/v1/auth/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Arrivo-Client": "app" },
    body: JSON.stringify({ client: "app", username, password, label: "snapshot benchmark" }),
  });
  const body = (await response.json().catch(() => ({}))) as { sessionToken?: string; error?: { code?: string } };
  if (response.status !== 200 || !body.sessionToken) {
    throw new Error(`Sign-in refused: ${response.status} ${body.error?.code ?? "unknown"}`);
  }
  return body.sessionToken;
}

async function readSnapshot(baseUrl: string, token: string, tripId: string) {
  const start = performance.now();
  const response = await fetch(`${baseUrl}/api/v1/trips/${tripId}`, {
    headers: { Authorization: `Bearer ${token}`, "Accept-Encoding": "identity" },
  });
  const body = await response.text();
  const elapsedMs = performance.now() - start;
  if (response.status !== 200) throw new Error(`Snapshot read failed: ${response.status}`);
  return { body, elapsedMs };
}

async function main() {
  const baseUrl = requireEnv("BENCHMARK_BASE_URL").replace(/\/$/, "");
  const username = requireEnv("BENCHMARK_USERNAME");
  const password = requireEnv("BENCHMARK_PASSWORD");
  try {
    // The target is a disposable benchmark database: drop the previous run's user (its trips cascade) so a re-run works.
    await db.delete(users).where(eq(users.username, username));
    const passwordHash = await bcrypt.hash(password, 10);
    const [user] = await db
      .insert(users)
      .values({ username, name: "Benchmark User", passwordHash, role: "admin" })
      .returning({ id: users.id });
    const tripIds = {
      typical: await seedTrip(user.id, "Benchmark User", "typical", TRIP_SHAPES.typical),
      large: await seedTrip(user.id, "Benchmark User", "large", TRIP_SHAPES.large),
    };
    const token = await signIn(baseUrl, username, password);
    let largeGzipBytes = 0;
    for (const name of ["typical", "large"] as const) {
      for (let warmUp = 0; warmUp < WARM_UPS; warmUp++) await readSnapshot(baseUrl, token, tripIds[name]);
      const times: number[] = [];
      let lastBody = "";
      for (let request = 0; request < TIMED_REQUESTS; request++) {
        const { body, elapsedMs } = await readSnapshot(baseUrl, token, tripIds[name]);
        times.push(Math.round(elapsedMs * 10) / 10);
        lastBody = body;
      }
      const result = summarize(name, TRIP_SHAPES[name], lastBody, times);
      if (name === "large") largeGzipBytes = result.gzipBytes;
      process.stdout.write(JSON.stringify(result) + "\n");
    }
    process.stdout.write(JSON.stringify({ decision: decideDeltaSync(largeGzipBytes), largeGzipBytes }) + "\n");
  } finally {
    await client.end();
  }
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
