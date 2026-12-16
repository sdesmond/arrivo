import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ api: mocks.api }));
import { getOverviewMetric } from "@/lib/api/contract/admin";
import { OverviewMetrics } from "./overview-metrics";
const checkedAt = "2026-10-31T12:00:00.000Z";
const later = "2026-10-31T12:01:00.000Z";
const numberMetric = { status: "ok", value: 0, checkedAt } as const;
function mount() {
  return render(
    <OverviewMetrics
      version={{ status: "ok", value: "1.0", checkedAt }}
      database={{ status: "ok", value: "Healthy", checkedAt }}
      storage={{ status: "ok", value: "Healthy", checkedAt }}
      uploadBytes={numberMetric}
      users={numberMetric}
      admins={numberMetric}
      pending={numberMetric}
      trips={numberMetric}
      documents={numberMetric}
      failedSignIns={numberMetric}
      adminActions={{ status: "ok", value: [], checkedAt }}
    />
  );
}
const cases = [
  ["Version", "version"],
  ["Database", "database"],
  ["Document storage", "storage"],
  ["Upload storage", "upload-bytes"],
  ["Users", "users"],
  ["Admins", "admins"],
  ["Pending setup", "pending"],
  ["Trips", "trips"],
  ["Documents", "documents"],
  ["Failed sign-ins (24 hours)", "failed-sign-ins"],
  ["Recent admin actions", "admin-actions"],
] as const;
describe("OverviewMetrics", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });
  it.each(cases)("connects %s to the %s metric endpoint and updates only that row", async (label, metric) => {
    mocks.api.mockResolvedValue({ status: "ok", value: metric === "admin-actions" ? [] : 7, checkedAt: later });
    const { container } = mount();
    expect(screen.getAllByRole("button")).toHaveLength(11);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: `Refresh ${label}` })));
    expect(mocks.api).toHaveBeenCalledOnce();
    expect(mocks.api).toHaveBeenCalledWith(getOverviewMetric, { params: { metric }, body: {} });
    const row = screen.getByText(label, { exact: true }).parentElement!;
    expect(within(row).getByText(/^Checked/)).toHaveAttribute("datetime", later);
    expect(container.querySelectorAll(`time[datetime="${checkedAt}"]`)).toHaveLength(10);
    expect(container.querySelector("dl")).toHaveClass("grid");
  });
  it("keeps the stale value when the endpoint answers unavailable", async () => {
    mocks.api.mockResolvedValue({ status: "unavailable", checkedAt: later });
    mount();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh Users" })));
    const row = screen.getByText("Users", { exact: true }).parentElement!;
    expect(within(row).getByText(/^Checked/)).toHaveAttribute("datetime", checkedAt);
    expect(screen.getByRole("button", { name: "Retry Users" })).toBeInTheDocument();
  });
  it("keeps other rows usable during a pending user count refresh", () => {
    mocks.api.mockReturnValue(new Promise(() => {}));
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Refresh Users" }));
    expect(screen.getByRole("button", { name: "Refresh Users" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Refresh Admins" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Refresh Pending setup" })).toBeEnabled();
  });
});
