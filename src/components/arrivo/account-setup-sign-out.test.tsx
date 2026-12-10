import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

import { ApiClientError } from "@/lib/api/client";
import { AccountSetupSignOut } from "./account-setup-sign-out";

const onUnavailable = vi.fn();
const onContinue = vi.fn();
const paths = () => api.mock.calls.map(([endpoint]) => `${endpoint.method} ${endpoint.path}`);

function renderSignOut() {
  return render(<AccountSetupSignOut onUnavailable={onUnavailable} onContinue={onContinue} />);
}

beforeEach(() => {
  vi.clearAllMocks();
  api.mockImplementation(async (endpoint: { method: string }) =>
    endpoint.method === "GET" ? { state: "sign_out_required" } : { signedOut: true, redirectTo: "/sign-in" }
  );
});

describe("AccountSetupSignOut", () => {
  it("shows a focused heading and explicit submit without setup fields or dialog", () => {
    renderSignOut();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Sign out to continue setup.");
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Sign out and continue" })).toHaveClass("h-11");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });

  it("re-checks the link, then ends the session and continues", async () => {
    const user = userEvent.setup();
    renderSignOut();
    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(onContinue).toHaveBeenCalled());
    expect(paths()).toEqual(["GET /api/v1/account-setup", "DELETE /api/v1/auth/session"]);
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it("ends nothing and shows the unavailable page when the link is dead", async () => {
    const user = userEvent.setup();
    api.mockResolvedValue({ state: "unavailable" });
    renderSignOut();
    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(onUnavailable).toHaveBeenCalled());
    expect(paths()).toEqual(["GET /api/v1/account-setup"]);
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("just continues when no other account is signed in any more", async () => {
    const user = userEvent.setup();
    api.mockResolvedValue({ state: "ready", username: "pending", policy: {} });
    renderSignOut();
    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(onContinue).toHaveBeenCalled());
    expect(paths()).toEqual(["GET /api/v1/account-setup"]);
  });

  it("treats a session that is already gone as signed out", async () => {
    const user = userEvent.setup();
    api.mockImplementation(async (endpoint: { method: string }) => {
      if (endpoint.method === "GET") return { state: "sign_out_required" };
      throw new ApiClientError(401, "unauthenticated", "Sign in");
    });
    renderSignOut();
    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(onContinue).toHaveBeenCalled());
  });

  it("supports keyboard submission and shows an accessible error with retry", async () => {
    const user = userEvent.setup();
    api.mockRejectedValueOnce(new ApiClientError(500, "server_error", "boom"));
    renderSignOut();
    screen.getByRole("button").focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not sign out. Try again.");
    await user.click(screen.getByRole("button", { name: "Sign out and continue" }));
    await waitFor(() => expect(onContinue).toHaveBeenCalled());
  });

  it("disables repeated submissions while pending", async () => {
    const user = userEvent.setup();
    api.mockReturnValue(new Promise(() => {}));
    renderSignOut();
    await user.click(screen.getByRole("button"));
    expect(await screen.findByRole("button", { name: "Sign out and continue" })).toBeDisabled();
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("reloads /account-setup by default", async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    render(<AccountSetupSignOut onUnavailable={onUnavailable} />);
    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-setup"));
    vi.unstubAllGlobals();
  });
});
