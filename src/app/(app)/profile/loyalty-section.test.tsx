import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { stubPlainHttpClipboard } from "@/test-utils/plain-http-clipboard";
import { FIELD_LIMITS } from "@/lib/validation-limits";
import { LoyaltySection } from "./loyalty-section";
import { api, ApiClientError } from "@/lib/api/client";
import { addLoyaltyNumber, deleteLoyaltyNumber } from "@/lib/api/contract/profile";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api: vi.fn().mockResolvedValue(undefined),
}));

const LOYALTY_NUMBER = { id: "loyalty-1", programName: "Test Airlines", memberNumber: "TA-123456", position: 0 };

describe("LoyaltySection icon controls", () => {
  it("keeps copy and remove targets at 44px and confirms the copy with the shared toast", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(
      <LoyaltySection
        loyaltyNumbers={[{ id: "loyalty-1", programName: "Test Airlines", memberNumber: "TA-123456", position: 0 }]}
      />
    );

    const copy = screen.getByRole("button", { name: "Copy member number" });
    const remove = screen.getByRole("button", { name: "Remove Test Airlines" });
    expect(copy).toHaveClass("size-11", "shrink-0");
    expect(remove).toHaveClass("size-11", "shrink-0");
    expect(copy).toHaveAttribute("title", "Copy member number");
    expect(remove).toHaveAttribute("title", "Remove");

    await user.click(copy);
    expect(writeText).toHaveBeenCalledWith("TA-123456");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied to clipboard"));
    expect(screen.getByRole("button", { name: "Copy member number" })).toHaveClass("size-11");
  });

  it("copies through the fallback when the Clipboard API is unavailable", async () => {
    const user = userEvent.setup();
    const { execCommand, restore } = stubPlainHttpClipboard();
    try {
      render(<LoyaltySection loyaltyNumbers={[LOYALTY_NUMBER]} />);
      await user.click(screen.getByRole("button", { name: "Copy member number" }));
      expect(execCommand).toHaveBeenCalledWith("copy");
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied to clipboard"));
    } finally {
      restore();
    }
  });

  it("reports a failed copy instead of confirming it", async () => {
    const user = userEvent.setup();
    vi.mocked(toast.error).mockClear();
    vi.mocked(toast.success).mockClear();
    const { restore } = stubPlainHttpClipboard();
    Object.defineProperty(document, "execCommand", { value: vi.fn(() => false), configurable: true, writable: true });
    try {
      render(<LoyaltySection loyaltyNumbers={[LOYALTY_NUMBER]} />);
      await user.click(screen.getByRole("button", { name: "Copy member number" }));
      expect(toast.error).toHaveBeenCalledWith("Could not copy member number.");
      expect(toast.success).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });
});

describe("LoyaltySection adding", () => {
  it("caps program name and member number at the shared limits", () => {
    render(<LoyaltySection loyaltyNumbers={[]} />);
    expect(screen.getByPlaceholderText("Program name")).toHaveAttribute(
      "maxLength",
      String(FIELD_LIMITS.loyaltyProgram)
    );
    expect(screen.getByPlaceholderText("Member #")).toHaveAttribute("maxLength", String(FIELD_LIMITS.loyaltyNumber));
  });

  it("sends one add with a client id, then clears the fields", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    render(<LoyaltySection loyaltyNumbers={[]} />);

    await user.type(screen.getByPlaceholderText("Program name"), "  SkyMiles ");
    await user.type(screen.getByPlaceholderText("Member #"), "42");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(screen.getByPlaceholderText("Program name")).toHaveValue(""));
    expect(screen.getByPlaceholderText("Member #")).toHaveValue("");
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith(addLoyaltyNumber, {
      params: {},
      body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), programName: "SkyMiles", memberNumber: "42" },
    });
  });

  it("keeps the typed values, shows the server message and retries under the same id", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    vi.mocked(toast.error).mockClear();
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError(500, "internal_error", "Could not add loyalty number."));
    render(<LoyaltySection loyaltyNumbers={[]} />);

    await user.type(screen.getByPlaceholderText("Program name"), "SkyMiles");
    await user.type(screen.getByPlaceholderText("Member #"), "42");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not add loyalty number."));
    expect(screen.getByPlaceholderText("Program name")).toHaveValue("SkyMiles");
    expect(screen.getByPlaceholderText("Member #")).toHaveValue("42");

    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    const ids = vi.mocked(api).mock.calls.map((call) => (call[1] as { body: { id: string } }).body.id);
    expect(ids[0]).toBe(ids[1]);
  });

  it("mints a new id when the draft is edited after a failed add", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError(500, "internal_error", "Nope."));
    render(<LoyaltySection loyaltyNumbers={[]} />);
    await user.type(screen.getByPlaceholderText("Program name"), "SkyMiles");
    await user.type(screen.getByPlaceholderText("Member #"), "42");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());

    await user.type(screen.getByPlaceholderText("Member #"), "3");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    const ids = vi.mocked(api).mock.calls.map((call) => (call[1] as { body: { id: string } }).body.id);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it("uses a different id for each successful add", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    render(<LoyaltySection loyaltyNumbers={[]} />);
    for (const number of ["42", "42"]) {
      await user.type(screen.getByPlaceholderText("Program name"), "SkyMiles");
      await user.type(screen.getByPlaceholderText("Member #"), number);
      await user.click(screen.getByRole("button", { name: "Add" }));
      await waitFor(() => expect(screen.getByPlaceholderText("Program name")).toHaveValue(""));
    }
    const ids = vi.mocked(api).mock.calls.map((call) => (call[1] as { body: { id: string } }).body.id);
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it("removes a number by id", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    render(<LoyaltySection loyaltyNumbers={[LOYALTY_NUMBER]} />);

    await user.click(screen.getByRole("button", { name: "Remove Test Airlines" }));

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(deleteLoyaltyNumber, { params: { id: "loyalty-1" }, body: {} })
    );
  });

  it("shows a toast when removing fails", async () => {
    const user = userEvent.setup();
    vi.mocked(toast.error).mockClear();
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError(500, "internal_error", "Could not remove it."));
    render(<LoyaltySection loyaltyNumbers={[LOYALTY_NUMBER]} />);

    await user.click(screen.getByRole("button", { name: "Remove Test Airlines" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not remove it."));
  });

  it("locks the fields and ignores Enter while an add is in flight", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => {};
    vi.mocked(api).mockClear();
    vi.mocked(api).mockImplementationOnce(
      () => new Promise<undefined>((resolve) => (finish = () => resolve(undefined)))
    );
    render(<LoyaltySection loyaltyNumbers={[]} />);

    await user.type(screen.getByPlaceholderText("Program name"), "SkyMiles");
    await user.type(screen.getByPlaceholderText("Member #"), "42{Enter}");
    await waitFor(() => expect(screen.getByPlaceholderText("Member #")).toHaveAttribute("readonly"));
    expect(screen.getByPlaceholderText("Program name")).toHaveAttribute("readonly");

    await user.type(screen.getByPlaceholderText("Member #"), "9{Enter}");
    expect(screen.getByPlaceholderText("Member #")).toHaveValue("42");
    expect(api).toHaveBeenCalledTimes(1);

    finish();
    await waitFor(() => expect(screen.getByPlaceholderText("Member #")).toHaveValue(""));
    expect(screen.getByPlaceholderText("Member #")).not.toHaveAttribute("readonly");
  });
});
