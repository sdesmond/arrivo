import { describe, expect, it } from "vitest";
import { matchesEtag } from "./etag";

describe("matchesEtag", () => {
  it.each(['"abc"', 'W/"abc"', '"other", "abc"', ' "other" ,W/"abc" ', "*"])("matches %j", (header) => {
    expect(matchesEtag(header, '"abc"')).toBe(true);
  });

  it.each([null, "", "abc", '"abcd"', '"other", "another"'])("does not match %j", (header) => {
    expect(matchesEtag(header, '"abc"')).toBe(false);
  });
});
