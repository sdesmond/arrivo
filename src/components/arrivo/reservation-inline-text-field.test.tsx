import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PLACEHOLDER_STYLE, ReservationInlineTextField } from "./reservation-inline-text-field";
import { FIELD_LIMITS } from "@/lib/validation-limits";

const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: { error: (...args: unknown[]) => toastError(...args) },
}));

describe("ReservationInlineTextField", () => {
  it("renders the value when non-empty", () => {
    render(
      <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={vi.fn()} />
    );

    expect(screen.getByRole("button", { name: "Acme Air" })).toBeInTheDocument();
  });

  it("renders the placeholder, muted, when the value is empty", () => {
    render(<ReservationInlineTextField value="" placeholder="Add notes" ariaLabel="Notes" onSave={vi.fn()} />);

    const button = screen.getByRole("button", { name: "Add notes" });
    expect(button).toBeInTheDocument();
    expect(button).toHaveStyle({ fontStyle: "italic" });
  });

  it("exports the shared placeholder style", () => {
    expect(PLACEHOLDER_STYLE).toMatchObject({ color: "var(--fg-3)", fontSize: 13, fontStyle: "italic" });
  });

  it("enters edit mode on click, showing an input with the current value", async () => {
    const user = userEvent.setup();
    render(
      <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={vi.fn()} />
    );

    await user.click(screen.getByRole("button", { name: "Acme Air" }));

    const input = screen.getByRole("textbox", { name: "Provider" });
    expect(input).toHaveValue("Acme Air");
  });

  it("saves on Enter for single-line fields", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={onSave} />
    );

    await user.click(screen.getByRole("button", { name: "Acme Air" }));
    const input = screen.getByRole("textbox", { name: "Provider" });
    await user.clear(input);
    await user.type(input, "New Air");
    await user.keyboard("{Enter}");

    expect(onSave).toHaveBeenCalledWith("New Air");
    expect(screen.queryByRole("textbox", { name: "Provider" })).not.toBeInTheDocument();
  });

  it("trims surrounding whitespace before calling onSave", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={onSave} />
    );

    await user.click(screen.getByRole("button", { name: "Acme Air" }));
    const input = screen.getByRole("textbox", { name: "Provider" });
    await user.clear(input);
    await user.type(input, "  New Air  ");
    await user.keyboard("{Enter}");

    expect(onSave).toHaveBeenCalledWith("New Air");
  });

  it("treats whitespace-only input as empty on save", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={onSave} />
    );

    await user.click(screen.getByRole("button", { name: "Acme Air" }));
    const input = screen.getByRole("textbox", { name: "Provider" });
    await user.clear(input);
    await user.type(input, "   ");
    await user.keyboard("{Enter}");

    expect(onSave).toHaveBeenCalledWith("");
  });

  it("saves on blur", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <div>
        <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={onSave} />
        <button type="button">Elsewhere</button>
      </div>
    );

    await user.click(screen.getByRole("button", { name: "Acme Air" }));
    const input = screen.getByRole("textbox", { name: "Provider" });
    await user.clear(input);
    await user.type(input, "New Air");
    await user.click(screen.getByRole("button", { name: "Elsewhere" }));

    expect(onSave).toHaveBeenCalledWith("New Air");
  });

  it("cancels on Escape without calling onSave and returns focus to the display button", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={onSave} />
    );

    await user.click(screen.getByRole("button", { name: "Acme Air" }));
    const input = screen.getByRole("textbox", { name: "Provider" });
    await user.clear(input);
    await user.type(input, "New Air");
    await user.keyboard("{Escape}");

    expect(onSave).not.toHaveBeenCalled();
    const displayButton = screen.getByRole("button", { name: "Acme Air" });
    expect(displayButton).toHaveFocus();
  });

  it("renders a textarea without Enter-save in multiline mode", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(
      <ReservationInlineTextField
        value="Some notes"
        placeholder="Add notes"
        ariaLabel="Notes"
        multiline
        onSave={onSave}
      />
    );

    await user.click(screen.getByRole("button", { name: "Some notes" }));
    const textarea = screen.getByRole("textbox", { name: "Notes" });
    expect(textarea.tagName).toBe("TEXTAREA");

    await user.type(textarea, "{enter}more text");

    expect(onSave).not.toHaveBeenCalled();
    expect(textarea).toHaveValue("Some notes\nmore text");
  });

  it("chip mode: renders filled value with accent-soft background and accent-ink color", () => {
    render(
      <ReservationInlineTextField
        chip
        value="JFK Airport"
        placeholder="Add location"
        ariaLabel="Location"
        onSave={vi.fn()}
      />
    );

    const button = screen.getByRole("button", { name: "JFK Airport" });
    expect(button).toBeInTheDocument();
    expect(button.style).toMatchObject({ background: "var(--accent-soft)", color: "var(--accent-ink)" });
  });

  it("chip mode: renders placeholder with fg-4 color and no background when empty", () => {
    render(
      <ReservationInlineTextField chip value="" placeholder="Add location" ariaLabel="Location" onSave={vi.fn()} />
    );

    const button = screen.getByRole("button", { name: "Add location" });
    expect(button).toBeInTheDocument();
    expect(button.style).toMatchObject({ color: "var(--fg-4)", background: "none" });
  });

  it("chip mode: enters edit mode on click", async () => {
    const user = userEvent.setup();
    render(
      <ReservationInlineTextField
        chip
        value="JFK Airport"
        placeholder="Add location"
        ariaLabel="Location"
        onSave={vi.fn()}
      />
    );

    await user.click(screen.getByRole("button", { name: "JFK Airport" }));

    expect(screen.getByRole("textbox", { name: "Location" })).toHaveValue("JFK Airport");
  });

  it("chip mode: renders icon when provided", () => {
    render(
      <ReservationInlineTextField
        chip
        icon={<svg data-testid="map-pin" />}
        value="JFK Airport"
        placeholder="Add location"
        ariaLabel="Location"
        onSave={vi.fn()}
      />
    );

    expect(screen.getByTestId("map-pin")).toBeInTheDocument();
  });

  it("shows a toast error and stays in edit mode with the draft preserved when onSave rejects", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("Provider is required."));
    const user = userEvent.setup();
    render(
      <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={onSave} />
    );

    await user.click(screen.getByRole("button", { name: "Acme Air" }));
    const input = screen.getByRole("textbox", { name: "Provider" });
    await user.clear(input);
    await user.type(input, "   ");
    await user.keyboard("{Enter}");

    expect(toastError).toHaveBeenCalledWith("Provider is required.");
    expect(screen.getByRole("textbox", { name: "Provider" })).toHaveValue("   ");
  });

  it("ignores a blur save while an Enter-triggered save is already in flight", async () => {
    let resolveSave: (() => void) | undefined;
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        })
    );
    const user = userEvent.setup();
    render(
      <div>
        <ReservationInlineTextField value="Acme Air" placeholder="Add provider" ariaLabel="Provider" onSave={onSave} />
        <button type="button">Elsewhere</button>
      </div>
    );

    await user.click(screen.getByRole("button", { name: "Acme Air" }));
    const input = screen.getByRole("textbox", { name: "Provider" });
    await user.clear(input);
    await user.type(input, "New Air");
    await user.keyboard("{Enter}");
    fireEvent.blur(input, { relatedTarget: screen.getByRole("button", { name: "Elsewhere" }) });

    expect(onSave).toHaveBeenCalledTimes(1);

    resolveSave?.();
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Provider" })).not.toBeInTheDocument());
  });
});

describe("ReservationInlineTextField maxLength", () => {
  it("applies maxLength to the single-line and multiline editors", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <ReservationInlineTextField value="a" placeholder="p" ariaLabel="Provider" maxLength={12} onSave={vi.fn()} />
    );
    await user.click(screen.getByRole("button", { name: "a" }));
    expect(screen.getByRole("textbox", { name: "Provider" })).toHaveAttribute("maxLength", "12");
    unmount();

    render(
      <ReservationInlineTextField
        value="n"
        placeholder="p"
        ariaLabel="Notes"
        multiline
        maxLength={34}
        onSave={vi.fn()}
      />
    );
    await user.click(screen.getByRole("button", { name: "n" }));
    expect(screen.getByRole("textbox", { name: "Notes" })).toHaveAttribute("maxLength", "34");
  });
});
