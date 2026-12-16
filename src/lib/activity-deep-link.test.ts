import { describe, expect, it } from "vitest";
import { ActivityEventType } from "@/data/types";
import { encodeActivityCursor } from "@/lib/activity-queries";
import { parseActivityQuery } from "./activity-deep-link";

const ACTOR = "3f2b8a4e-5c1d-4e7a-9b6f-0a1b2c3d4e5f";

describe("parseActivityQuery", () => {
  it("returns an empty query when no filter is given", () => {
    expect(parseActivityQuery({})).toEqual({});
  });

  it("keeps a valid actor, type and instants, normalizing the instants", () => {
    const query = parseActivityQuery({
      actor: ACTOR,
      type: ActivityEventType.SignIn,
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-01-02",
    });
    expect(query).toEqual({
      actorId: ACTOR,
      type: ActivityEventType.SignIn,
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-01-02T00:00:00.000Z",
    });
  });

  it("uses the first value of a repeated parameter", () => {
    expect(parseActivityQuery({ actor: [ACTOR, "other"] })).toEqual({ actorId: ACTOR });
  });

  it("drops an unreadable from or to so the next page does not fail", () => {
    expect(parseActivityQuery({ from: "not a date", to: "also not" })).toEqual({});
  });

  it("drops an actor that is not an id", () => {
    expect(parseActivityQuery({ actor: "someone" })).toEqual({});
  });

  it("drops an unknown event type", () => {
    expect(parseActivityQuery({ type: "nope" })).toEqual({});
  });

  it("round-trips a readable cursor and drops an unreadable one", () => {
    const cursor = encodeActivityCursor(new Date("2026-01-01T00:00:00.000Z"), "11111111-1111-4111-8111-111111111111");
    expect(parseActivityQuery({ cursor })).toEqual({ cursor });
    expect(parseActivityQuery({ cursor: "garbage" })).toEqual({});
  });
});
