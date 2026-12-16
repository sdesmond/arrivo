import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { ApiClientError } from "@/lib/api/client";
import { getAdminRecovery } from "@/lib/api/contract/admin-recovery";
import { AdminRecoveryPageClient } from "./page-client";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

beforeEach(() => {
  api.mockReset();
});

it("loads link status and renders the form with the current rules", async () => {
  api.mockResolvedValue({
    state: "ready",
    secret: "PENDING",
    qrDataUrl: "data:image/png;base64,abc",
    policy: { ...DEFAULT_PASSWORD_POLICY, minLength: 12 },
  });
  render(<AdminRecoveryPageClient />);
  expect(screen.getByRole("status")).toHaveTextContent("Checking your recovery link");
  expect(await screen.findByRole("list")).toHaveTextContent("12 to 20 characters");
  expect(api).toHaveBeenCalledWith(getAdminRecovery, { params: {}, body: {} });
});

it("says the rules are unavailable without showing a form", async () => {
  api.mockRejectedValue(new ApiClientError(503, "password_policy_unavailable", "Password rules are unavailable."));
  render(<AdminRecoveryPageClient />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Password rules are unavailable");
  expect(screen.queryByLabelText("Password", { exact: true })).not.toBeInTheDocument();
});

it("shows the generic unavailable page for an unusable link", async () => {
  api.mockResolvedValue({ state: "unavailable" });
  render(<AdminRecoveryPageClient />);
  const heading = await screen.findByRole("heading", { name: "Recovery link unavailable" });
  await waitFor(() => expect(heading).toHaveFocus());
});

it("ignores a stale status response from a superseded effect", async () => {
  const stale = Promise.withResolvers<{ state: "unavailable" }>();
  api.mockReturnValueOnce(stale.promise).mockResolvedValue({
    state: "ready",
    secret: "PENDING",
    qrDataUrl: "data:image/png;base64,abc",
    policy: DEFAULT_PASSWORD_POLICY,
  });
  render(<AdminRecoveryPageClient />, { reactStrictMode: true });
  expect(await screen.findByRole("heading", { name: "Recover account" })).toBeVisible();
  await act(async () => stale.resolve({ state: "unavailable" }));
  expect(screen.getByRole("heading", { name: "Recover account" })).toBeVisible();
});
