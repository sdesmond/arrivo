// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { OriginUnavailableError } from "@/lib/api/errors";
import { ORIGIN_UNAVAILABLE_MESSAGE, requireLinkOrigin } from "./link-origin";

afterEach(() => vi.unstubAllEnvs());

describe("requireLinkOrigin", () => {
  it("returns the configured origin", () => {
    vi.stubEnv("NEXTAUTH_URL", "https://arrivo.example/some/path");
    expect(requireLinkOrigin()).toBe("https://arrivo.example");
  });

  it("falls back to AUTH_URL", () => {
    vi.stubEnv("NEXTAUTH_URL", "");
    vi.stubEnv("AUTH_URL", "http://lan.example:3000");
    expect(requireLinkOrigin()).toBe("http://lan.example:3000");
  });

  it("throws OriginUnavailableError with the shared message when neither is usable", () => {
    vi.stubEnv("NEXTAUTH_URL", "");
    vi.stubEnv("AUTH_URL", "ftp://nope");
    expect(() => requireLinkOrigin()).toThrow(OriginUnavailableError);
    expect(() => requireLinkOrigin()).toThrow(ORIGIN_UNAVAILABLE_MESSAGE);
  });
});
