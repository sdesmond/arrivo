import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as navigation from "next/navigation";
const { issue, check } = vi.hoisted(() => ({ issue: vi.fn(), check: vi.fn() }));
vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: (endpoint: { method: string }, input: { params: { id: string } }) =>
    endpoint.method === "GET" ? check(input.params.id) : issue(input.params.id),
}));
import { ApiClientError } from "@/lib/api/client";
import { ResetPasswordDialog } from "./reset-password-dialog";
const refresh = vi.fn();
const push = vi.fn();
const refusal = (status: number, code: string, message = "Refused.") => new ApiClientError(status, code, message);
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh, push });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
async function generate() {
  render(<ResetPasswordDialog userId="target" username="alex" />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Reset password: alex" }));
  await user.click(await screen.findByRole("button", { name: "Generate link" }));
  return user;
}
it("keeps the server-rendered trigger disabled until hydration", () => {
  const markup = renderToString(<ResetPasswordDialog userId="target" username="alex" />);
  const container = document.createElement("div");
  container.innerHTML = markup;
  expect(container.querySelector('button[aria-label="Reset password: alex"]')).toBeDisabled();
  render(<ResetPasswordDialog userId="target" username="alex" />);
  expect(screen.getByRole("button", { name: "Reset password: alex" })).toBeEnabled();
});
it("opens by keyboard, generates once and focuses a selectable one-time link", async () => {
  issue.mockResolvedValue({
    userId: "target",
    username: "alex",
    resetUrl: "https://arrivo.example/reset",
    expiresAt: "2026-10-29T13:00:00Z",
  });
  render(<ResetPasswordDialog userId="target" username="alex" />);
  const user = userEvent.setup();
  screen.getByRole("button", { name: "Reset password: alex" }).focus();
  await user.keyboard("{Enter}");
  expect(issue).not.toHaveBeenCalled();
  await user.click(await screen.findByRole("button", { name: "Generate link" }));
  const heading = await screen.findByRole("heading", { name: "Password reset link ready" });
  await waitFor(() => expect(heading).toHaveFocus());
  expect(screen.getByText("https://arrivo.example/reset")).toHaveClass("select-text");
  expect(issue).toHaveBeenCalledExactlyOnceWith("target");
});

it("restores focus on Escape without issuing", async () => {
  render(<ResetPasswordDialog userId="target" username="alex" />);
  const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Reset password: alex" });
  await user.click(trigger);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(issue).not.toHaveBeenCalled();
});

it.each([
  [refusal(409, "conflict"), "changed"],
  [new ApiClientError(409, "conflict", "Refused.", undefined, undefined, undefined, undefined, true), "changed"],
  [refusal(403, "forbidden"), "changed"],
])("shows the changed refusal for %# and refreshes Users", async (error) => {
  issue.mockRejectedValue(error);
  await generate();
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not generate a link. Refresh Users and try again.");
  expect(screen.queryByRole("button", { name: "Generate link" })).not.toBeInTheDocument();
  expect(refresh).toHaveBeenCalledOnce();
});

it("shows the server message for an unavailable origin and stays ready", async () => {
  issue.mockRejectedValue(refusal(503, "origin_unavailable", "Configure NEXTAUTH_URL."));
  await generate();
  expect(await screen.findByRole("alert")).toHaveTextContent("Configure NEXTAUTH_URL.");
  expect(screen.getByRole("button", { name: "Generate link" })).toBeVisible();
});

it.each(["app_unavailable", "retry_later"])("shows the generic message for %s and stays ready", async (code) => {
  issue.mockRejectedValue(refusal(503, code));
  await generate();
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not generate a link. Refresh Users and try again.");
  expect(screen.getByRole("button", { name: "Generate link" })).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
});

it("sends a lost session to sign-in", async () => {
  issue.mockRejectedValue(refusal(401, "unauthenticated"));
  await generate();
  await waitFor(() => expect(push).toHaveBeenCalledWith("/sign-in"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("requires account reconciliation after an unknown result", async () => {
  issue.mockRejectedValueOnce(new Error("connection lost"));
  check.mockResolvedValueOnce({ state: "completed" });
  const user = await generate();
  await user.click(await screen.findByRole("button", { name: "Check account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Previous result cannot be recovered");
  expect(await screen.findByRole("button", { name: "Generate link" })).toBeVisible();
  expect(check).toHaveBeenCalledWith("target");
});

it("shows a changed account when the check finds the target missing", async () => {
  issue.mockRejectedValueOnce(refusal(500, "internal_error"));
  check.mockResolvedValueOnce({ state: "missing" });
  const user = await generate();
  await user.click(await screen.findByRole("button", { name: "Check account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Account changed. Refresh Users.");
  expect(refresh).toHaveBeenCalled();
});

it("stays uncertain when the check fails, and sends a lost session to sign-in", async () => {
  issue.mockRejectedValueOnce(new Error("lost"));
  check.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(refusal(401, "unauthenticated"));
  const user = await generate();
  await user.click(await screen.findByRole("button", { name: "Check account" }));
  await user.click(await screen.findByRole("button", { name: "Check account" }));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/sign-in"));
  expect(screen.getByRole("status")).toHaveTextContent("Result uncertain");
});
