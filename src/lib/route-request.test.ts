// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSelect, mockFrom, mockWhere } = vi.hoisted(() => ({
  mockSelect: vi.fn(),
  mockFrom: vi.fn(),
  mockWhere: vi.fn(),
}));

vi.mock("@/db", () => ({ db: { select: mockSelect } }));
vi.mock("@/db/schema", () => ({ events: { id: "id", tripId: "tripId" } }));
// Each operator returns a description of itself, so a test can read the where clause the query was given.
vi.mock("drizzle-orm", () => ({
  and: (...conditions: unknown[]) => ({ and: conditions }),
  eq: (column: unknown, value: unknown) => ({ eq: [column, value] }),
  inArray: (column: unknown, values: unknown) => ({ inArray: [column, values] }),
}));

import { events as eventsTable } from "@/db/schema";
import { assertEventsBelongToTrip, RouteEventMembershipError } from "./route-request";

const event = { version: 1, id: "event-1", name: "Museum", position: 0, locationLat: 48.85, locationLng: 2.35 };

describe("assertEventsBelongToTrip", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSelect.mockReturnValue({ from: mockFrom });
    mockFrom.mockReturnValue({ where: mockWhere });
  });

  it("skips the query for an empty event list", async () => {
    await expect(assertEventsBelongToTrip("trip-1", [])).resolves.toBeUndefined();
    expect(mockSelect).not.toHaveBeenCalled();
  });

  it("passes when every event belongs to the trip", async () => {
    mockWhere.mockResolvedValue([{ id: "event-1" }]);
    await expect(assertEventsBelongToTrip("trip-1", [event])).resolves.toBeUndefined();
  });

  it("limits the query to the requested trip and the requested event ids", async () => {
    mockWhere.mockResolvedValue([{ id: "event-1" }, { id: "event-2" }]);
    await assertEventsBelongToTrip("trip-1", [event, { ...event, id: "event-2" }]);
    expect(mockFrom).toHaveBeenCalledExactlyOnceWith(eventsTable);
    expect(mockWhere).toHaveBeenCalledExactlyOnceWith({
      and: [{ eq: ["tripId", "trip-1"] }, { inArray: ["id", ["event-1", "event-2"]] }],
    });
  });

  it("rejects when any event is foreign", async () => {
    mockWhere.mockResolvedValue([{ id: "event-1" }]);
    const result = assertEventsBelongToTrip("trip-1", [event, { ...event, id: "event-2" }]);
    await expect(result).rejects.toBeInstanceOf(RouteEventMembershipError);
    await expect(result).rejects.toThrow("Event(s) do not belong to trip");
  });
});
