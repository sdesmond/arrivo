import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WishlistSection } from "./wishlist-section";
import { toast } from "sonner";
import { FIELD_LIMITS } from "@/lib/validation-limits";
import { api, ApiClientError } from "@/lib/api/client";
import { addWishlistDestination, deleteWishlistDestination } from "@/lib/api/contract/profile";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api: vi.fn().mockResolvedValue(undefined),
}));

const DESTINATION = { id: "destination-1", name: "Kyoto", position: 0 };

describe("WishlistSection icon controls", () => {
  it("provides a named 44px remove target that deletes the destination by id", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    render(<WishlistSection wishlistDestinations={[DESTINATION]} />);
    const remove = screen.getByRole("button", { name: "Remove Kyoto" });
    expect(remove).toHaveClass("size-11", "shrink-0");
    expect(remove).toHaveAttribute("title", "Remove");
    await user.click(remove);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(deleteWishlistDestination, { params: { id: "destination-1" }, body: {} })
    );
  });
});

describe("WishlistSection adding", () => {
  it("caps the destination at the shared wishlist limit", () => {
    render(<WishlistSection wishlistDestinations={[]} />);
    expect(screen.getByPlaceholderText("e.g. Kyoto, Japan")).toHaveAttribute(
      "maxLength",
      String(FIELD_LIMITS.wishlistDestination)
    );
  });

  it("sends one add with a client id, then clears the field", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    render(<WishlistSection wishlistDestinations={[]} />);

    await user.type(screen.getByPlaceholderText("e.g. Kyoto, Japan"), " Lisbon ");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(screen.getByPlaceholderText("e.g. Kyoto, Japan")).toHaveValue(""));
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith(addWishlistDestination, {
      params: {},
      body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: "Lisbon" },
    });
  });

  it("keeps the typed destination, shows a toast and retries under the same id", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    vi.mocked(toast.error).mockClear();
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError(500, "internal_error", "Could not add destination."));
    render(<WishlistSection wishlistDestinations={[]} />);

    await user.type(screen.getByPlaceholderText("e.g. Kyoto, Japan"), "Lisbon");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not add destination."));
    expect(screen.getByPlaceholderText("e.g. Kyoto, Japan")).toHaveValue("Lisbon");

    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    const ids = vi.mocked(api).mock.calls.map((call) => (call[1] as { body: { id: string } }).body.id);
    expect(ids[0]).toBe(ids[1]);
  });

  it("mints a new id when the draft is edited after a failed add", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError(500, "internal_error", "Nope."));
    render(<WishlistSection wishlistDestinations={[]} />);
    const input = screen.getByPlaceholderText("e.g. Kyoto, Japan");
    await user.type(input, "Lisbon");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add" })).toBeEnabled());

    await user.type(input, "s");
    await user.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    const ids = vi.mocked(api).mock.calls.map((call) => (call[1] as { body: { id: string } }).body.id);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it("uses a different id for each successful add", async () => {
    const user = userEvent.setup();
    vi.mocked(api).mockClear();
    render(<WishlistSection wishlistDestinations={[]} />);
    const input = screen.getByPlaceholderText("e.g. Kyoto, Japan");
    for (let attempt = 0; attempt < 2; attempt++) {
      await user.type(input, "Lisbon");
      await user.click(screen.getByRole("button", { name: "Add" }));
      await waitFor(() => expect(input).toHaveValue(""));
    }
    const ids = vi.mocked(api).mock.calls.map((call) => (call[1] as { body: { id: string } }).body.id);
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
  });

  it("shows a toast when removing fails", async () => {
    const user = userEvent.setup();
    vi.mocked(toast.error).mockClear();
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError(500, "internal_error", "Could not remove it."));
    render(<WishlistSection wishlistDestinations={[DESTINATION]} />);

    await user.click(screen.getByRole("button", { name: "Remove Kyoto" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not remove it."));
  });

  it("locks the field and ignores Enter while an add is in flight", async () => {
    const user = userEvent.setup();
    let finish: () => void = () => {};
    vi.mocked(api).mockClear();
    vi.mocked(api).mockImplementationOnce(
      () => new Promise<undefined>((resolve) => (finish = () => resolve(undefined)))
    );
    render(<WishlistSection wishlistDestinations={[]} />);

    const field = screen.getByPlaceholderText("e.g. Kyoto, Japan");
    await user.type(field, "Lisbon{Enter}");
    await waitFor(() => expect(field).toHaveAttribute("readonly"));

    await user.type(field, "x{Enter}");
    expect(field).toHaveValue("Lisbon");
    expect(api).toHaveBeenCalledTimes(1);

    finish();
    await waitFor(() => expect(field).toHaveValue(""));
    expect(field).not.toHaveAttribute("readonly");
  });
});
