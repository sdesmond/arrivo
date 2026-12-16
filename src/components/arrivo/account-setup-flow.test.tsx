import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

import { ApiClientError } from "@/lib/api/client";
import { AccountSetupFlow } from "./account-setup-flow";

const READY = { state: "ready", username: "pending.person", policy: DEFAULT_PASSWORD_POLICY };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AccountSetupFlow", () => {
  it("shows a status line while it reads the link, then the form for a ready link", async () => {
    api.mockResolvedValue(READY);
    render(<AccountSetupFlow />);
    expect(screen.getByRole("status")).toHaveTextContent("Checking your setup link");
    expect(await screen.findByRole("dialog", { name: "Set up your account" })).toHaveTextContent("pending.person");
    expect(screen.queryByText(/Checking your setup link/)).not.toBeInTheDocument();
    expect(api).toHaveBeenCalledWith(expect.objectContaining({ path: "/api/v1/account-setup" }), {
      params: {},
      body: {},
    });
  });

  it("shows the sign-out prompt for another account", async () => {
    api.mockResolvedValue({ state: "sign_out_required" });
    render(<AccountSetupFlow />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Sign out to continue setup.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the generic unavailable page, focusing its heading", async () => {
    api.mockResolvedValue({ state: "unavailable" });
    render(<AccountSetupFlow />);
    const heading = await screen.findByRole("heading", { level: 1 });
    expect(heading).toHaveTextContent("Setup link unavailable");
    expect(heading).toHaveFocus();
    expect(screen.getByText(/Ask an administrator for a new one/)).toBeInTheDocument();
  });

  it("says the rules are unavailable, without the dialog", async () => {
    api.mockRejectedValue(new ApiClientError(503, "password_policy_unavailable", "Password rules are unavailable."));
    render(<AccountSetupFlow />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Password rules are unavailable");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Set up your account");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("words any other failure generically", async () => {
    api.mockRejectedValue(new Error("offline"));
    render(<AccountSetupFlow />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
  });

  it("swaps to the unavailable page when the form finds the link dead", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce(READY);
    api.mockRejectedValueOnce(new ApiClientError(404, "not_found", "This setup link can't be used."));
    render(<AccountSetupFlow />);
    await screen.findByRole("dialog");
    await user.type(screen.getByLabelText("Name"), "Alex");
    await user.type(screen.getByLabelText("Password"), "long-enough");
    await user.type(screen.getByLabelText("Confirm password"), "long-enough");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Setup link unavailable");
  });

  it("reads the status again when the form finds another account signed in", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce(READY);
    api.mockRejectedValueOnce(new ApiClientError(409, "conflict", "This setup link is for another account."));
    api.mockResolvedValueOnce({ state: "sign_out_required" });
    render(<AccountSetupFlow />);
    await screen.findByRole("dialog");
    await user.type(screen.getByLabelText("Name"), "Alex");
    await user.type(screen.getByLabelText("Password"), "long-enough");
    await user.type(screen.getByLabelText("Confirm password"), "long-enough");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Sign out to continue setup.");
    expect(api).toHaveBeenCalledTimes(3);
  });

  it("swaps to the unavailable page when sign-out finds the link dead", async () => {
    const user = userEvent.setup();
    api.mockResolvedValueOnce({ state: "sign_out_required" });
    api.mockResolvedValueOnce({ state: "unavailable" });
    render(<AccountSetupFlow />);
    await user.click(await screen.findByRole("button", { name: "Sign out and continue" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Setup link unavailable"));
  });

  it("hands a finished setup to onFinished", async () => {
    const user = userEvent.setup();
    const onFinished = vi.fn();
    api.mockResolvedValueOnce(READY);
    api.mockResolvedValueOnce({ signedIn: true });
    render(<AccountSetupFlow onFinished={onFinished} />);
    await screen.findByRole("dialog");
    await user.type(screen.getByLabelText("Name"), "Alex");
    await user.type(screen.getByLabelText("Password"), "long-enough");
    await user.type(screen.getByLabelText("Confirm password"), "long-enough");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith({ signedIn: true }));
  });

  it("ignores a stale status that arrives after a newer read", async () => {
    // StrictMode runs the read twice (mount, cleanup, mount): the first read is stale once the second starts.
    const resolvers: Array<(value: unknown) => void> = [];
    api.mockImplementation(() => new Promise((done) => resolvers.push(done)));
    render(
      <StrictMode>
        <AccountSetupFlow />
      </StrictMode>
    );
    await waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[1](READY);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await act(async () => resolvers[0]({ state: "unavailable" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByText("Setup link unavailable")).not.toBeInTheDocument();
  });

  it("ignores a stale failure that arrives after a newer read", async () => {
    const settlers: Array<{ resolve: (value: unknown) => void; reject: (reason: unknown) => void }> = [];
    api.mockImplementation(() => new Promise((resolve, reject) => settlers.push({ resolve, reject })));
    render(
      <StrictMode>
        <AccountSetupFlow />
      </StrictMode>
    );
    await waitFor(() => expect(settlers).toHaveLength(2));
    settlers[1].resolve(READY);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await act(async () => settlers[0].reject(new Error("offline")));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
