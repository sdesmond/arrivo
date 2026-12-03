import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { removeTrustedDevice } from "@/lib/api/contract/account-security";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const api = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", async (original) => ({ ...(await original<typeof import("@/lib/api/client")>()), api }));

import { TrustedDevicesList } from "./trusted-devices-list";

const DEVICES = [
  {
    id: "device-1",
    label: "Chrome on macOS",
    lastUsedAt: "2026-10-21T12:00:00.000Z",
    mfaRememberedUntil: "2026-11-20T12:00:00.000Z",
    isCurrent: true,
  },
  { id: "device-2", label: "Safari on iPhone", lastUsedAt: "2026-10-01T08:00:00.000Z", isCurrent: false },
];

describe("TrustedDevicesList", () => {
  beforeEach(() => vi.clearAllMocks());

  it("explains the empty state", () => {
    render(<TrustedDevicesList devices={[]} />);
    expect(screen.getByText("No browsers yet.")).toBeInTheDocument();
  });

  it("lists each browser with last use, this-browser marker and two-factor window", () => {
    render(<TrustedDevicesList devices={DEVICES} />);
    const [current, other] = within(screen.getByRole("list", { name: "Your browsers" })).getAllByRole("listitem");
    expect(current).toHaveTextContent("Chrome on macOS · This browser");
    expect(current).toHaveTextContent("Last used Oct 21, 2026");
    expect(current).toHaveTextContent("Skips two-factor until Nov 20, 2026");
    expect(other).toHaveTextContent("Safari on iPhone");
    expect(other).not.toHaveTextContent("This browser");
    expect(other).not.toHaveTextContent("Skips two-factor");
  });

  it("removes another browser through the API and refreshes the list", async () => {
    api.mockResolvedValue(null);
    render(<TrustedDevicesList devices={DEVICES} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Remove Safari on iPhone" }));
    expect(api).toHaveBeenCalledExactlyOnceWith(removeTrustedDevice, { params: { id: "device-2" }, body: {} });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remove Chrome on macOS (this browser)" })).toBeInTheDocument();
  });

  it("goes to sign-in when removing this browser ends the session", async () => {
    api.mockResolvedValue({ signedOut: true, redirectTo: "/sign-in" });
    render(<TrustedDevicesList devices={DEVICES} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Remove Chrome on macOS (this browser)" }));
    expect(api).toHaveBeenCalledExactlyOnceWith(removeTrustedDevice, { params: { id: "device-1" }, body: {} });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/sign-in"));
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
