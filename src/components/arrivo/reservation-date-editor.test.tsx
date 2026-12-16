import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { patchReservation } = vi.hoisted(() => ({ patchReservation: vi.fn() }));
vi.mock("./use-reservation-patch", () => ({ useReservationPatch: () => patchReservation }));
vi.mock("@/components/ui/date-picker", () => ({
  DatePicker: ({
    value,
    onChange,
    "aria-label": ariaLabel,
    style,
  }: {
    value?: string;
    onChange: (value: string | undefined) => void;
    "aria-label"?: string;
    style?: React.CSSProperties;
  }) => (
    <input
      aria-label={ariaLabel}
      style={style}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
    />
  ),
}));
vi.mock("@/components/ui/time-picker", () => ({
  TimePicker: ({
    value,
    onChange,
    "aria-label": ariaLabel,
    style,
  }: {
    value?: string;
    onChange: (value: string | undefined) => void;
    "aria-label"?: string;
    style?: React.CSSProperties;
  }) => (
    <input
      aria-label={ariaLabel}
      style={style}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value || undefined)}
    />
  ),
}));

import { ReservationDateEditor } from "./reservation-date-editor";
import { ReservationType } from "@/data/types";

const props = {
  reservationId: "res-1",
  type: ReservationType.Other,
  startAt: "2026-08-01T10:00:00.000Z",
  endAt: "2026-08-02T12:00:00.000Z",
};

beforeEach(() => {
  vi.resetAllMocks();
  patchReservation.mockResolvedValue(undefined);
});

it("scales every expanded date and time control with the font-size setting", async () => {
  const user = userEvent.setup();
  render(<ReservationDateEditor {...props} onSaved={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  for (const label of ["Start date", "Start time", "End date", "End time"]) {
    expect(screen.getByLabelText(label).style.fontSize).toBe("calc(13px * var(--font-scale))");
  }
});

it.each([
  ["Start", "End"],
  ["End", "Start"],
])("retains an incomplete %s draft without saving a changed %s time", async (incomplete, changed) => {
  const onSaved = vi.fn();
  const user = userEvent.setup();
  render(<ReservationDateEditor {...props} onSaved={onSaved} />);
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  expect(screen.getByLabelText("Start date").parentElement?.parentElement).toHaveFocus();
  const incompleteTime = screen.getByLabelText(`${incomplete} time`);
  const changedTime = screen.getByLabelText(`${changed} time`);
  await user.clear(incompleteTime);
  await user.clear(changedTime);
  await user.type(changedTime, "13:00");
  await user.click(document.body);

  expect(screen.getByRole("status")).toHaveTextContent("Enter both a date and a time.");
  expect(incompleteTime).toHaveValue("");
  expect(changedTime).toHaveValue("13:00");
  expect(patchReservation).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
});

it("saves a complete date pair on keyboard exit", async () => {
  const onSaved = vi.fn();
  const user = userEvent.setup();
  render(<ReservationDateEditor {...props} onSaved={onSaved} />);
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  await user.clear(screen.getByLabelText("End time"));
  await user.type(screen.getByLabelText("End time"), "13:00");
  await user.tab();

  const endAt = "2026-08-02T13:00:00.000Z";
  expect(patchReservation).toHaveBeenCalledWith("res-1", { endAt });
  expect(onSaved).toHaveBeenCalledWith({ startAt: props.startAt, endAt });
  expect(screen.queryByLabelText("End time")).not.toBeInTheDocument();
});

it("sends a cleared time as null and reports the resolved dates", async () => {
  const onSaved = vi.fn();
  const user = userEvent.setup();
  render(<ReservationDateEditor {...props} onSaved={onSaved} />);
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  await user.clear(screen.getByLabelText("End date"));
  await user.clear(screen.getByLabelText("End time"));
  await user.tab();
  await waitFor(() => expect(patchReservation).toHaveBeenCalledWith("res-1", { endAt: null }));
  expect(onSaved).toHaveBeenCalledWith({ startAt: props.startAt, endAt: undefined });
});

it("shows the API error and keeps the editor open when the save fails", async () => {
  patchReservation.mockRejectedValue(new Error("Trip cannot exceed 45 days."));
  const onSaved = vi.fn();
  const user = userEvent.setup();
  render(<ReservationDateEditor {...props} onSaved={onSaved} />);
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  await user.clear(screen.getByLabelText("End time"));
  await user.type(screen.getByLabelText("End time"), "13:00");
  await user.tab();
  expect(await screen.findByText("Trip cannot exceed 45 days.")).toBeInTheDocument();
  expect(onSaved).not.toHaveBeenCalled();
  expect(screen.getByLabelText("End date")).toBeInTheDocument();
});

it("falls back to a generic message for a non-Error failure and closes on Escape", async () => {
  patchReservation.mockRejectedValue("oops");
  const user = userEvent.setup();
  render(<ReservationDateEditor {...props} onSaved={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  await user.clear(screen.getByLabelText("End time"));
  await user.type(screen.getByLabelText("End time"), "13:00");
  await user.tab();
  expect(await screen.findByText("Failed to save dates.")).toBeInTheDocument();
  await user.click(screen.getByLabelText("End date"));
  await user.keyboard("{Escape}");
  expect(screen.queryByLabelText("End date")).not.toBeInTheDocument();
});

it("returns focus to the collapsed trigger when Escape closes the editor", async () => {
  const user = userEvent.setup();
  render(<ReservationDateEditor {...props} onSaved={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  await user.click(screen.getByLabelText("End date"));
  await user.keyboard("{Escape}");
  expect(screen.getByRole("button", { name: /Aug/ })).toHaveFocus();
  expect(patchReservation).not.toHaveBeenCalled();
});

it("keeps stored seconds and milliseconds when an unchanged draft is left", async () => {
  const onSaved = vi.fn();
  const user = userEvent.setup();
  render(
    <ReservationDateEditor
      {...props}
      startAt="2026-08-01T10:00:30.250Z"
      endAt="2026-08-02T12:00:45.500Z"
      onSaved={onSaved}
    />
  );
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  await user.click(screen.getByLabelText("End time"));
  await user.tab();
  await waitFor(() => expect(screen.queryByLabelText("End time")).not.toBeInTheDocument());
  expect(patchReservation).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
});

it("still sends a change made at minute precision to a stored sub-minute time", async () => {
  const user = userEvent.setup();
  render(<ReservationDateEditor {...props} startAt="2026-08-01T10:00:30.250Z" onSaved={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: /Aug/ }));
  await user.clear(screen.getByLabelText("Start time"));
  await user.type(screen.getByLabelText("Start time"), "11:00");
  await user.click(screen.getByLabelText("End time"));
  await user.tab();
  await waitFor(() => expect(patchReservation).toHaveBeenCalledWith("res-1", { startAt: "2026-08-01T11:00:00.000Z" }));
});
