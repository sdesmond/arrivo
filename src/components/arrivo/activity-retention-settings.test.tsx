import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, ApiClientError } from "@/lib/api/client";
import { getActivityRetention, putActivityRetention } from "@/lib/api/contract/admin";

const { save, refresh } = vi.hoisted(() => ({ save: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/api/client", { spy: true });
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
import { ActivityRetentionSettings } from "./activity-retention-settings";
const initial = { status: "ok" as const, days: 90 as const, expired: true, checkedAt: "2026-10-26T12:00:00.000Z" };
async function selectDays(days: number) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("combobox", { name: "Activity retention" }));
  await user.click(await screen.findByRole("option", { name: `${days} days` }));
  return user;
}
describe("ActivityRetentionSettings", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    router.push.mockReset();
    vi.mocked(api).mockImplementation((endpoint, input) => (endpoint.method === "PUT" ? save(input) : refresh(input)));
    refresh.mockResolvedValue(initial);
  });
  it("shows saved policy separately from pending cleanup", () => {
    render(<ActivityRetentionSettings initial={initial} />);
    expect(screen.getByText("Saved retention: 90 days")).toBeInTheDocument();
    expect(screen.getByText(/Expired activity pending cleanup/)).toBeInTheDocument();
  });
  it("does not save selection automatically and cancel preserves policy", async () => {
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(30);
    expect(save).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(save).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: "Save retention" })).toHaveFocus());
  });
  it("confirms shortening and updates policy without inline success text or inferring cleanup", async () => {
    save.mockResolvedValue({ days: 30 });
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(30);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    await user.click(screen.getByRole("button", { name: "Confirm retention change" }));
    await screen.findByText("Saved retention: 30 days");
    expect(screen.queryByText("Retention saved: 30 days")).not.toBeInTheDocument();
    expect(vi.mocked(api)).toHaveBeenCalledWith(putActivityRetention, {
      params: {},
      body: { days: 30, expectedDays: 90 },
    });
    expect(screen.queryByText(/No expired activity found/)).not.toBeInTheDocument();
  });
  it("saves lengthening without confirmation", async () => {
    save.mockResolvedValue({ days: 180 });
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(180);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    await screen.findByText("Saved retention: 180 days");
    expect(screen.queryByText("Retention saved: 180 days")).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
  it("retains failed selection, refreshes saved baseline and renews confirmation", async () => {
    save.mockRejectedValue(
      new ApiClientError(409, "conflict", "private", undefined, undefined, undefined, undefined, true)
    );
    refresh.mockResolvedValue({ ...initial, days: 180 });
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(30);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    await user.click(screen.getByRole("button", { name: "Confirm retention change" }));
    await screen.findByText(/Policy changed elsewhere/);
    expect(screen.getByRole("combobox")).toHaveTextContent("30 days");
    await screen.findByText("Saved retention: 180 days");
    expect(api).toHaveBeenCalledWith(getActivityRetention, { params: {}, body: {} });
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
  it.each([
    [403, "forbidden"],
    [503, "activity_unavailable"],
    [422, "validation_failed"],
  ])("shows safe %s save errors", async (status, code) => {
    save.mockRejectedValue(new ApiClientError(status, code, "private"));
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(180);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    await screen.findByRole("alert");
    expect(screen.getByRole("combobox")).toHaveTextContent("180 days");
  });
  it("refresh shows timestamped absence and unavailable on failure", async () => {
    refresh.mockResolvedValueOnce({ ...initial, expired: false }).mockRejectedValueOnce(new Error("private"));
    render(<ActivityRetentionSettings initial={initial} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Refresh cleanup status" }));
    await screen.findByText(/No expired activity found at/);
    await user.click(screen.getByRole("button", { name: "Refresh cleanup status" }));
    await screen.findByText("Cleanup status unavailable.");
  });
  it("renders unavailable initial inspection", () => {
    render(<ActivityRetentionSettings initial={{ status: "unavailable" }} />);
    expect(screen.getByText("Cleanup status unavailable.")).toBeInTheDocument();
  });
  it("contains an offline save and refreshes the saved baseline", async () => {
    save.mockRejectedValueOnce(new Error("private"));
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(180);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save retention. Try again.");
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("sends a signed-out save to sign-in without a message or a refresh", async () => {
    save.mockRejectedValue(new ApiClientError(401, "unauthenticated", "private"));
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(180);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });
  it("sends a signed-out re-read after a stale save to sign-in", async () => {
    save.mockRejectedValue(
      new ApiClientError(409, "conflict", "private", undefined, undefined, undefined, undefined, true)
    );
    refresh.mockRejectedValue(new ApiClientError(401, "unauthenticated", "private"));
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(180);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("Cleanup status unavailable.")).not.toBeInTheDocument();
  });
  it("sends a signed-out cleanup refresh to sign-in instead of showing unavailable", async () => {
    refresh.mockRejectedValue(new ApiClientError(401, "unauthenticated", "private"));
    render(<ActivityRetentionSettings initial={initial} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Refresh cleanup status" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByText("Cleanup status unavailable.")).not.toBeInTheDocument();
  });
  it("shows the admin-access message for the real origin refusal, since it shares the forbidden code", async () => {
    save.mockRejectedValue(new ApiClientError(403, "forbidden", "Request origin is not allowed."));
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(180);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Admin access is required to save retention.");
  });
  it("matches the admin-access message on the forbidden code, not on any 403 (a code not sent today)", async () => {
    save.mockRejectedValue(new ApiClientError(403, "future_refusal", "private"));
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(180);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save retention. Try again.");
  });
  it("shows the admin-access message for the forbidden code", async () => {
    save.mockRejectedValue(new ApiClientError(403, "forbidden", "private"));
    render(<ActivityRetentionSettings initial={initial} />);
    const user = await selectDays(180);
    await user.click(screen.getByRole("button", { name: "Save retention" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Admin access is required to save retention.");
  });
});
