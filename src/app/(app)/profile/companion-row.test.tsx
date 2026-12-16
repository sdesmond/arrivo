import * as React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { act } from "react";
import userEvent from "@testing-library/user-event";

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api: vi.fn().mockResolvedValue(undefined),
}));

import { api, ApiClientError } from "@/lib/api/client";
import { deleteCompanion, updateCompanion } from "@/lib/api/contract/profile";
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("@/components/ui/date-picker", () => ({
  DatePicker: ({
    value,
    onChange,
  }: {
    value?: string;
    onChange: (v: string | undefined) => void;
    placeholder?: string;
  }) => (
    <input
      data-testid="date-picker"
      type="text"
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
    />
  ),
}));

vi.mock("@/components/arrivo/form-section", () => ({
  Field: ({
    children,
    label,
    error,
  }: {
    children: React.ReactNode;
    label: string;
    htmlFor?: string;
    error?: string;
  }) => (
    <div>
      <label>{label}</label>
      {children}
      {error && <p role="alert">{error}</p>}
    </div>
  ),
}));

import { CompanionRow } from "./companion-row";
import type { Companion } from "@/data/types";
import { stubPlainHttpClipboard } from "@/test-utils/plain-http-clipboard";

const baseCompanion: Companion = {
  id: "c1",
  name: "Alice Travel",
  age: 30,
  passportNumber: "PA001",
  passportExpiry: "2028-06-01",
  passportNationality: "American",
  knownTravelerNumber: undefined,
  username: undefined,
  position: 0,
};

it("can save an unrelated change when legacy values would fail current validation", async () => {
  const user = userEvent.setup();
  render(
    <CompanionRow
      companion={{
        ...baseCompanion,
        name: " ",
        age: 999,
        passportNumber: "x".repeat(21),
        knownTravelerNumber: "x".repeat(21),
      }}
    />
  );
  await user.click(screen.getByRole("button", { name: /^Edit/ }));
  await user.type(screen.getByPlaceholderText("@username"), "alice");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(api).toHaveBeenCalledWith(updateCompanion, { params: { id: "c1" }, body: { username: "alice" } });
});

it("disables every draft input during a pending edit and restores them after failure", async () => {
  const user = userEvent.setup();
  let rejectWrite: (error: Error) => void = () => undefined;
  vi.mocked(api).mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectWrite = reject;
      })
  );
  const { container } = render(<CompanionRow companion={baseCompanion} />);
  await user.click(screen.getByRole("button", { name: "Edit Alice Travel" }));
  await user.type(screen.getByDisplayValue("Alice Travel"), "!");
  await user.click(screen.getByRole("button", { name: "Save" }));
  const inputs = container.querySelectorAll("input");
  expect(inputs).toHaveLength(7);
  for (const input of inputs) expect(input).toBeDisabled();
  await act(async () => rejectWrite(new ApiClientError(500, "server_error", "Could not save.")));
  for (const input of inputs) expect(input).toBeEnabled();
  expect(screen.getByDisplayValue("Alice Travel!")).toBeInTheDocument();
});

describe("CompanionRow", () => {
  it("copies populated companion passport and known traveler numbers", async () => {
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    render(<CompanionRow companion={{ ...baseCompanion, knownTravelerNumber: "123456789" }} />);
    await user.click(screen.getByRole("button", { name: "Edit Alice Travel" }));
    await user.click(screen.getByRole("button", { name: "Copy passport number" }));
    await user.click(screen.getByRole("button", { name: "Copy known traveler number" }));
    expect(writeText).toHaveBeenNthCalledWith(1, "PA001");
    expect(writeText).toHaveBeenNthCalledWith(2, "123456789");
    const { toast } = await import("sonner");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied to clipboard"));
    await user.clear(screen.getByDisplayValue("PA001"));
    expect(screen.queryByRole("button", { name: "Copy passport number" })).not.toBeInTheDocument();
  });

  it("copies through the fallback when the Clipboard API is unavailable", async () => {
    const user = userEvent.setup();
    const { execCommand, restore } = stubPlainHttpClipboard();
    try {
      render(<CompanionRow companion={{ ...baseCompanion, knownTravelerNumber: "123456789" }} />);
      await user.click(screen.getByRole("button", { name: "Edit Alice Travel" }));
      await user.click(screen.getByRole("button", { name: "Copy passport number" }));
      await user.click(screen.getByRole("button", { name: "Copy known traveler number" }));
      expect(execCommand).toHaveBeenCalledTimes(2);
      expect(execCommand).toHaveBeenCalledWith("copy");
    } finally {
      restore();
    }
  });

  it("saves a companion without inline success text", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: "Edit Alice Travel" }));
    await user.type(screen.getByDisplayValue("Alice Travel"), "!");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("button", { name: "Edit Alice Travel" })).toHaveFocus();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("provides titled 44px edit, collapse, and remove targets", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    const edit = screen.getByRole("button", { name: "Edit Alice Travel" });
    const remove = screen.getByRole("button", { name: "Remove Alice Travel" });
    expect(edit).toHaveClass("size-11", "shrink-0");
    expect(remove).toHaveClass("size-11", "shrink-0");
    expect(edit).toHaveAttribute("title", "Edit Alice Travel");
    expect(remove).toHaveAttribute("title", "Remove Alice Travel");
    await user.click(edit);
    const collapse = screen.getByRole("button", { name: "Collapse Alice Travel" });
    expect(collapse).toHaveClass("size-11");
    expect(collapse).toHaveAttribute("title", "Collapse Alice Travel");
    await user.click(collapse);
    expect(screen.getByRole("button", { name: "Edit Alice Travel" })).toHaveFocus();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders companion name in collapsed state", () => {
    render(<CompanionRow companion={baseCompanion} />);
    expect(screen.getByText("Alice Travel")).toBeInTheDocument();
    expect(screen.queryByTestId("date-picker")).not.toBeInTheDocument();
  });

  it("renders companion age alongside name", () => {
    render(<CompanionRow companion={baseCompanion} />);
    expect(screen.getByText("(30)")).toBeInTheDocument();
  });

  it("expands to show edit form on Edit button click", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    expect(screen.getByTestId("date-picker")).toBeInTheDocument();
  });

  it("shows pre-filled passport expiry in DatePicker after expand", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    expect(screen.getByDisplayValue("2028-06-01")).toBeInTheDocument();
  });

  it("collapses form when Cancel is clicked", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.queryByTestId("date-picker")).not.toBeInTheDocument();
  });

  it("calls updateCompanion with patch on Save", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    await user.type(screen.getByDisplayValue("Alice Travel"), "!");
    await user.click(screen.getByRole("button", { name: /^save$/i }));
    expect(api).toHaveBeenCalledWith(updateCompanion, { params: { id: "c1" }, body: { name: "Alice Travel!" } });
  });

  it("keeps Save disabled until a field changes and disables it again when the change is reverted", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const save = screen.getByRole("button", { name: /^save$/i });
    expect(save).toBeDisabled();

    const nameInput = screen.getByDisplayValue("Alice Travel");
    await user.type(nameInput, "!");
    expect(save).toBeEnabled();

    await user.type(nameInput, "{Backspace}");
    expect(save).toBeDisabled();
  });

  it("calls updateCompanion with updated expiry from DatePicker", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const datePicker = screen.getByTestId("date-picker");
    await user.clear(datePicker);
    await user.type(datePicker, "2031-12-31");
    await user.click(screen.getByRole("button", { name: /^save$/i }));
    expect(api).toHaveBeenCalledWith(updateCompanion, { params: { id: "c1" }, body: { passportExpiry: "2031-12-31" } });
  });

  it("calls deleteCompanion when Remove button is clicked", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /remove alice travel/i }));
    expect(api).toHaveBeenCalledWith(deleteCompanion, { params: { id: "c1" }, body: {} });
  });

  it("Save button is disabled when name is cleared", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const nameInput = screen.getByDisplayValue("Alice Travel");
    await user.clear(nameInput);
    expect(screen.getByRole("button", { name: /^save$/i })).toBeDisabled();
  });

  it("shows toast error when updateCompanion returns an error", async () => {
    const { toast } = await import("sonner");
    vi.mocked(api).mockRejectedValueOnce(new ApiClientError(422, "validation_failed", "Could not save companion."));
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    await user.type(screen.getByDisplayValue("Alice Travel"), "!");
    await user.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not save companion."));
    expect(screen.getByDisplayValue("Alice Travel!")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Edit Alice Travel" })).toHaveFocus();
  });

  it("shows name error and disables Save when name exceeds 50 chars (AC2)", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const nameInput = screen.getByDisplayValue("Alice Travel");
    fireEvent.change(nameInput, { target: { value: "A".repeat(51) } });
    expect(screen.getByRole("alert")).toHaveTextContent("Companion name must be 50 characters or fewer.");
    expect(screen.getByRole("button", { name: /^save$/i })).toBeDisabled();
  });

  it("clears name error when name is corrected (AC2)", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const nameInput = screen.getByDisplayValue("Alice Travel");
    fireEvent.change(nameInput, { target: { value: "A".repeat(51) } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.change(nameInput, { target: { value: "Alice" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows age error when age is out of range (AC3)", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const ageInput = screen.getByDisplayValue("30");
    await user.clear(ageInput);
    await user.type(ageInput, "999");
    expect(screen.getByRole("alert")).toHaveTextContent("Age must be between 0 and 120.");
  });

  it("clears age error when age field is cleared (AC3)", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const ageInput = screen.getByDisplayValue("30");
    await user.clear(ageInput);
    await user.type(ageInput, "999");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await user.clear(ageInput);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows passport number error when passport exceeds 20 chars (AC4)", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const passportInput = screen.getByDisplayValue("PA001");
    fireEvent.change(passportInput, { target: { value: "A".repeat(21) } });
    expect(screen.getByRole("alert")).toHaveTextContent("Passport number must be 20 characters or fewer.");
    expect(screen.getByRole("button", { name: /^save$/i })).toBeDisabled();
  });

  it("clears passport error when corrected (AC4)", async () => {
    const user = userEvent.setup();
    render(<CompanionRow companion={baseCompanion} />);
    await user.click(screen.getByRole("button", { name: /edit alice travel/i }));
    const passportInput = screen.getByDisplayValue("PA001");
    fireEvent.change(passportInput, { target: { value: "A".repeat(21) } });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.change(passportInput, { target: { value: "A12345678" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

it("sends zero and compares edits to the values when the form opened", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<CompanionRow companion={baseCompanion} />);
  await user.click(screen.getByRole("button", { name: "Edit Alice Travel" }));
  expect(screen.getByDisplayValue("Alice Travel")).toHaveFocus();
  rerender(<CompanionRow companion={{ ...baseCompanion, passportNationality: "Canadian" }} />);
  const age = screen.getByDisplayValue("30");
  await user.clear(age);
  await user.type(age, "0");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(api).toHaveBeenCalledWith(updateCompanion, { params: { id: "c1" }, body: { age: 0 } });
});
