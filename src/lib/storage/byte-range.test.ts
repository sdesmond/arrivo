import { describe, expect, it } from "vitest";
import { parseByteRange } from "./byte-range";

describe("parseByteRange", () => {
  it.each([
    ["bytes=0-3", 0, 3],
    ["bytes=2-2", 2, 2],
    ["bytes=4-", 4, 9],
    ["bytes=-3", 7, 9],
    ["bytes=-50", 0, 9],
    ["bytes=8-500", 8, 9],
    ["Bytes=0-3", 0, 3],
    [" bytes=0-3 ", 0, 3],
  ])("reads %j of 10 bytes as %i-%i", (header, start, end) => {
    expect(parseByteRange(header, 10)).toEqual({ kind: "range", start, end });
  });

  it.each([
    ["bytes=10-", 10],
    ["bytes=11-20", 10],
    ["bytes=-0", 10],
    ["bytes=0-", 0],
    ["bytes=0-3", 0],
    ["bytes=-5", 0],
  ])("finds %j unsatisfiable against %i bytes", (header, size) => {
    expect(parseByteRange(header, size)).toEqual({ kind: "unsatisfiable" });
  });

  it.each([
    "bytes=",
    "bytes=-",
    "bytes=a-b",
    "bytes 0-3",
    "bytes=0-3-5",
    "bytes=1.5-3",
    "items=0-3",
    "bytes=0-1,4-5",
    "bytes=0-3,",
    "bytes=5-2",
  ])("ignores %j", (header) => {
    expect(parseByteRange(header, 10)).toEqual({ kind: "ignore" });
  });
});
