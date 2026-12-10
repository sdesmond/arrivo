import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { removeSession } from "@/lib/api/contract/account-security";
import type { SessionSummary } from "@/data/types";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const api = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", async (original) => ({ ...(await original<typeof import("@/lib/api/client")>()), api }));

import { SessionsList } from "./sessions-list";

const SESSIONS: SessionSummary[] = [
  { id: "session-1", label: "Chrome on macOS", client: "web", lastUsedAt: "2026-10-21T12:00:00.000Z", isCurrent: true },
  { id: "session-2", label: "Arrivo iPhone", client: "app", lastUsedAt: "2026-10-01T08:00:00.000Z", isCurrent: false },
];

describe("SessionsList", () => {
  beforeEach(() => vi.clearAllMocks());

  it("explains the empty state", () => {
    render(<SessionsList sessions={[]} />);
    expect(screen.getByText("No sessions yet.")).toBeInTheDocument();
  });

  it("lists browsers and apps with kind, last use and a this-browser marker", () => {
    render(<SessionsList sessions={SESSIONS} />);
    const [current, other] = within(screen.getByRole("list", { name: "Your sessions" })).getAllByRole("listitem");
    expect(current).toHaveTextContent("Chrome on macOS · This browser");
    expect(current).toHaveTextContent("Browser · Last used Oct 21, 2026");
    expect(other).toHaveTextContent("Arrivo iPhone");
    expect(other).toHaveTextContent("App · Last used Oct 1, 2026");
    expect(other).not.toHaveTextContent("This browser");
  });

  it("signs out another session through the API and refreshes the list", async () => {
    api.mockResolvedValue(null);
    render(<SessionsList sessions={SESSIONS} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign out Arrivo iPhone" }));
    expect(api).toHaveBeenCalledExactlyOnceWith(removeSession, { params: { id: "session-2" }, body: {} });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(router.push).not.toHaveBeenCalled();
  });

  it("goes to sign-in when signing out this browser ends the session", async () => {
    api.mockResolvedValue({ signedOut: true, redirectTo: "/sign-in" });
    render(<SessionsList sessions={SESSIONS} />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Sign out Chrome on macOS (this browser)" }));
    expect(api).toHaveBeenCalledExactlyOnceWith(removeSession, { params: { id: "session-1" }, body: {} });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/sign-in"));
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
