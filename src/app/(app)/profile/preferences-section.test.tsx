import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ProfilePreferencesSection } from "./preferences-section";
import type { UserProfile } from "@/data/types";
import { api } from "@/lib/api/client";
import { updateProfile } from "@/lib/api/contract/profile";

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api: vi.fn().mockResolvedValue({ name: null, username: "x" }),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

const mockUser: UserProfile = {
  id: "u1",
  name: "Test",
  username: "test",
  dateFormat: "MM/DD/YYYY",
  currency: "USD",
  distanceUnit: "imperial",
  defaultCoverType: "photo",
  transitMode: null,
  walkThresholdMeters: null,
  passportNumber: null,
  passportExpiry: null,
  passportNationality: null,
  knownTravelerNumber: null,
  warningThreshold: 80,
  dangerThreshold: 90,
  loyaltyNumbers: [],
  wishlistDestinations: [],
  companions: [],
};

describe("ProfilePreferencesSection", () => {
  beforeEach(() => {
    vi.mocked(api).mockClear();
  });

  it("renders with initial values", () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    expect(screen.getByText("Date format")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Currency: United States Dollar USD/i })).toBeInTheDocument();
    expect(screen.getByText("Distance units")).toBeInTheDocument();
  });

  it("date format toggle changes selection", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    const dayMonthBtn = screen.getByRole("button", { name: "Day/Month" });
    expect(dayMonthBtn).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(dayMonthBtn);
    expect(dayMonthBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("distance unit toggle changes selection", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    const metricBtn = screen.getByRole("button", { name: "metric" });
    expect(metricBtn).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(metricBtn);
    expect(metricBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("currency picker is searchable and updates selection", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    await userEvent.click(screen.getByRole("button", { name: /Currency: United States Dollar USD/i }));
    await userEvent.type(screen.getByRole("textbox", { name: "Search currencies" }), "euro");
    await userEvent.click(screen.getByRole("option", { name: /Euro EUR/i }));

    expect(screen.getByRole("button", { name: /Currency: Euro EUR/i })).toBeInTheDocument();
  });

  it("Save button disabled when not dirty", () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("Save button enabled after changing date format", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    await userEvent.click(screen.getByRole("button", { name: "Day/Month" }));
    expect(screen.getByRole("button", { name: "Save" })).not.toBeDisabled();
  });

  it("stays dirty until both edited preferences are restored", async () => {
    const onDirtyChange = vi.fn();
    render(<ProfilePreferencesSection user={mockUser} onDirtyChange={onDirtyChange} />);
    const save = screen.getByRole("button", { name: "Save" });

    expect(save).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Day/Month" }));
    expect(save).toBeEnabled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    await userEvent.click(screen.getByRole("button", { name: "metric" }));
    expect(save).toBeEnabled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    await userEvent.click(screen.getByRole("button", { name: "Month/Day" }));
    expect(save).toBeEnabled();
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);

    await userEvent.click(screen.getByRole("button", { name: "imperial" }));
    expect(save).toBeDisabled();
    expect(onDirtyChange.mock.calls).toEqual([[true], [true], [true], [false]]);
  });

  it("omits a reverted preference from the patch when another edit remains", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    await userEvent.click(screen.getByRole("button", { name: "Day/Month" }));
    await userEvent.click(screen.getByRole("button", { name: "metric" }));
    await userEvent.click(screen.getByRole("button", { name: "imperial" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { dateFormat: "DD/MM/YYYY" } })
    );
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("sends only currency when only currency changes", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    await userEvent.click(screen.getByRole("button", { name: /Currency: United States Dollar USD/i }));
    await userEvent.click(screen.getByRole("option", { name: /Euro EUR/i }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { currency: "EUR" } }));
  });

  it("renders cover type toggle with three options", () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    expect(screen.getByText("Default trip cover type")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Photo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Map" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Graphic" })).toBeInTheDocument();
  });

  it("Photo is selected by default when no preference saved", () => {
    const userWithoutPref: UserProfile = { ...mockUser, defaultCoverType: undefined };
    render(<ProfilePreferencesSection user={userWithoutPref} />);
    expect(screen.getByRole("button", { name: "Photo" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Graphic" })).toHaveAttribute("aria-pressed", "false");
  });

  it("changing cover type enables Save and toggle reflects new value", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(screen.getByRole("button", { name: "Save" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Photo" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true");
  });

  it("saves cover type patch when changed", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    await userEvent.click(screen.getByRole("button", { name: "Map" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { defaultCoverType: "map" } })
    );
  });

  it("keeps edits made during a save dirty and submits only the remaining change", async () => {
    const response = Promise.withResolvers<Awaited<ReturnType<typeof api>>>();
    vi.mocked(api).mockReturnValueOnce(response.promise);
    const onDirtyChange = vi.fn();
    render(<ProfilePreferencesSection user={mockUser} onDirtyChange={onDirtyChange} />);
    const user = userEvent.setup();
    const save = screen.getByRole("button", { name: "Save" });

    await user.click(screen.getByRole("button", { name: "Day/Month" }));
    await user.click(save);
    await user.click(screen.getByRole("button", { name: "metric" }));
    response.resolve({ name: null, username: "test" });

    await waitFor(() => expect(save).toBeEnabled());
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    await user.click(save);
    await waitFor(() =>
      expect(api).toHaveBeenLastCalledWith(updateProfile, { params: {}, body: { distanceUnit: "metric" } })
    );
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it("saves graphic cover type patch", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    await userEvent.click(screen.getByRole("button", { name: "Graphic" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { defaultCoverType: "graphic" } })
    );
  });

  it("renders with saved Graphic preference selected", () => {
    const userWithGraphic: UserProfile = { ...mockUser, defaultCoverType: "graphic" };
    render(<ProfilePreferencesSection user={userWithGraphic} />);
    expect(screen.getByRole("button", { name: "Graphic" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Photo" })).toHaveAttribute("aria-pressed", "false");
  });

  it("renders Budget section with heading", () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    expect(screen.getByText("Budget")).toBeInTheDocument();
  });

  it("renders transit preference controls", () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    expect(screen.getByText("Getting Around")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Walk" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Drive" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Transit" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Walk if closer than" })).toHaveTextContent("Off");
  });

  it("defaults to Drive when no transit preference is saved", () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    expect(screen.getByRole("button", { name: "Drive" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Walk" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Transit" })).toHaveAttribute("aria-pressed", "false");
  });

  it("renders with saved Walk transit preference selected", () => {
    render(<ProfilePreferencesSection user={{ ...mockUser, transitMode: "walk" }} />);
    expect(screen.getByRole("button", { name: "Walk" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Drive" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Transit" })).toHaveAttribute("aria-pressed", "false");
  });

  it("saves changed transit mode", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    await userEvent.click(screen.getByRole("button", { name: "Walk" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { transitMode: "walk" } }));
  });

  it("converts imperial walk threshold to meters before saving", async () => {
    const user = userEvent.setup();
    render(<ProfilePreferencesSection user={mockUser} />);
    await user.click(screen.getByRole("combobox", { name: "Walk if closer than" }));
    await user.click(await screen.findByRole("option", { name: "200 ft" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { walkThresholdMeters: 61 } })
    );
  });

  it("sends null when a saved walk threshold is turned off", async () => {
    const user = userEvent.setup();
    render(<ProfilePreferencesSection user={{ ...mockUser, walkThresholdMeters: 61 }} />);
    await user.click(screen.getByRole("combobox", { name: "Walk if closer than" }));
    await user.click(await screen.findByRole("option", { name: "Off" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { walkThresholdMeters: null } })
    );
  });

  it("keeps stored walk threshold in meters when distance unit changes", async () => {
    const user = userEvent.setup();
    render(<ProfilePreferencesSection user={{ ...mockUser, walkThresholdMeters: 61 }} />);
    expect(screen.getByRole("combobox", { name: "Walk if closer than" })).toHaveTextContent("200 ft");
    await user.click(screen.getByRole("button", { name: "metric" }));
    expect(screen.getByRole("combobox", { name: "Walk if closer than" })).toHaveTextContent("61 m");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { distanceUnit: "metric" } })
    );
  });

  it("renders threshold selects with defaults", () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    expect(screen.getByRole("combobox", { name: "Warning %" })).toHaveTextContent(/^80/);
    expect(screen.getByRole("combobox", { name: "Danger %" })).toHaveTextContent(/^90/);
  });

  it("renders threshold selects with saved values", () => {
    const userWithThresholds: UserProfile = { ...mockUser, warningThreshold: 50, dangerThreshold: 75 };
    render(<ProfilePreferencesSection user={userWithThresholds} />);
    expect(screen.getByRole("combobox", { name: "Warning %" })).toHaveTextContent(/^50/);
    expect(screen.getByRole("combobox", { name: "Danger %" })).toHaveTextContent(/^75/);
  });

  it("danger options <= warning threshold are disabled", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Danger %" }));
    const disabledOption = await screen.findByRole("option", { name: "80%" });
    expect(disabledOption).toHaveAttribute("aria-disabled", "true");
  });

  it("caps warning at 90% and saves the adjusted danger at 100%", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Warning %" }));
    const maxWarning = await screen.findByRole("option", { name: "90%" });
    expect(screen.queryByRole("option", { name: "100%" })).not.toBeInTheDocument();
    await user.click(maxWarning);
    expect(screen.getByRole("combobox", { name: "Danger %" })).toHaveTextContent(/^100/);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, {
        params: {},
        body: { warningThreshold: 90, dangerThreshold: 100 },
      })
    );
  });

  it("Save enabled after changing warning threshold", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Warning %" }));
    await user.click(await screen.findByRole("option", { name: "50%" }));
    expect(screen.getByRole("button", { name: "Save" })).not.toBeDisabled();
  });

  it("sends both thresholds when only the warning threshold changes", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Warning %" }));
    await user.click(await screen.findByRole("option", { name: "50%" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, {
        params: {},
        body: { warningThreshold: 50, dangerThreshold: 90 },
      })
    );
  });

  it("marks dirty and sends both thresholds when only the danger threshold changes", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    const user = userEvent.setup();
    await user.click(screen.getByRole("combobox", { name: "Danger %" }));
    await user.click(await screen.findByRole("option", { name: "100%" }));
    expect(save).toBeEnabled();
    await user.click(save);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, {
        params: {},
        body: { warningThreshold: 80, dangerThreshold: 100 },
      })
    );
  });

  it("existing field functionality preserved alongside Budget section", async () => {
    render(<ProfilePreferencesSection user={mockUser} />);
    await userEvent.click(screen.getByRole("button", { name: "Day/Month" }));
    expect(screen.getByRole("button", { name: "Save" })).not.toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(updateProfile, { params: {}, body: { dateFormat: "DD/MM/YYYY" } })
    );
  });
});
