import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_PASSWORD_POLICY } from "@/data/types";
import { ApiClientError } from "@/lib/api/client";
import { getPasswordReset } from "@/lib/api/contract/password-reset";
import PasswordResetPage from "./page";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

beforeEach(() => {
  api.mockReset();
});

it("loads link status and renders the form with the current rules", async () => {
  api.mockResolvedValue({ state: "ready", policy: { ...DEFAULT_PASSWORD_POLICY, minLength: 12 } });
  render(<PasswordResetPage />);
  expect(screen.getByRole("status")).toHaveTextContent("Checking your reset link");
  expect(await screen.findByRole("list")).toHaveTextContent("12 to 20 characters");
  expect(api).toHaveBeenCalledWith(getPasswordReset, { params: {}, body: {} });
});

it("says the rules are unavailable without showing a form", async () => {
  api.mockRejectedValue(new ApiClientError(503, "password_policy_unavailable", "Password rules are unavailable."));
  render(<PasswordResetPage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("Password rules are unavailable");
  expect(screen.queryByLabelText("Password", { exact: true })).not.toBeInTheDocument();
});

it("shows the generic unavailable page for an unusable link", async () => {
  api.mockResolvedValue({ state: "unavailable" });
  render(<PasswordResetPage />);
  const heading = await screen.findByRole("heading", { name: "Reset link unavailable" });
  await waitFor(() => expect(heading).toHaveFocus());
});

it("ignores a stale status response from a superseded effect", async () => {
  const stale = Promise.withResolvers<{ state: "unavailable" }>();
  api.mockReturnValueOnce(stale.promise).mockResolvedValue({ state: "ready", policy: DEFAULT_PASSWORD_POLICY });
  render(<PasswordResetPage />, { reactStrictMode: true });
  expect(await screen.findByRole("heading", { name: "Reset password" })).toBeVisible();
  await act(async () => stale.resolve({ state: "unavailable" }));
  expect(screen.getByRole("heading", { name: "Reset password" })).toBeVisible();
});
