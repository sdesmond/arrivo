// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { revalidateSafely } from "./revalidate-safely";

const mocks = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));

describe("revalidateSafely", () => {
  beforeEach(() => {
    mocks.revalidatePath.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("revalidates every path without warning", () => {
    revalidateSafely(["/admin/security", "/profile"]);
    expect(mocks.revalidatePath.mock.calls).toEqual([["/admin/security"], ["/profile"]]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("warns and swallows a cache failure", () => {
    const failure = new Error("cache down");
    mocks.revalidatePath.mockImplementation(() => {
      throw failure;
    });
    expect(() => revalidateSafely(["/admin/users"])).not.toThrow();
    expect(console.warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("/admin/users"), failure);
  });
});
