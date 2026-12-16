import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as navigation from "next/navigation";
const { generate, check, notify, copied, copyFailed } = vi.hoisted(() => ({
  generate: vi.fn(),
  check: vi.fn(),
  notify: vi.fn(),
  copied: vi.fn(),
  copyFailed: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { info: notify, success: copied, error: copyFailed } }));
vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: (endpoint: { method: string }, input: { params: { id: string } }) =>
    endpoint.method === "GET" ? check(input.params.id) : generate(input.params.id),
}));
import { ApiClientError } from "@/lib/api/client";
import { RegenerateSetupLinkDialog } from "./regenerate-setup-link-dialog";
const refusal = (status: number, code: string, message = "Refused.") => new ApiClientError(status, code, message);
const success = {
  userId: "target",
  username: "pending",
  setupUrl: "https://arrivo.example/account-setup/open?token=sample",
  expiresAt: "2026-10-29T12:00:00.000Z",
};
describe("RegenerateSetupLinkDialog", () => {
  const refresh = vi.fn();
  const push = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh, push });
    generate.mockResolvedValue(success);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  async function open() {
    render(<RegenerateSetupLinkDialog userId="target" username="pending" />);
    const user = userEvent.setup();
    screen.getByRole("button", { name: "Generate new link: pending" }).focus();
    await user.keyboard("{Enter}");
    // The popup mounts after a transition; callers query inside it, so wait for it here.
    await screen.findByRole("dialog");
    return user;
  }
  async function submit() {
    const user = await open();
    await user.click(await screen.findByRole("button", { name: "Generate new link" }));
    return user;
  }
  it("opens by keyboard without issuing, and Escape returns focus", async () => {
    const user = await open();
    expect(generate).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate new link: pending" })).toHaveFocus());
  });
  it("cancels without generation and restores trigger focus", async () => {
    const user = await open();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate new link: pending" })).toHaveFocus());
    expect(generate).not.toHaveBeenCalled();
  });
  it("focuses one-time result, refreshes Users, copies and clears URL on close", async () => {
    const user = await submit();
    const heading = await screen.findByRole("heading", { name: "New setup link ready" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(generate).toHaveBeenCalledWith("target");
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByText(success.setupUrl)).toHaveClass("select-text");
    const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(copy).toHaveBeenCalledWith(success.setupUrl);
    await waitFor(() => expect(copied).toHaveBeenCalledWith("Copied to clipboard"));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Generate new link: pending" }));
    expect(screen.queryByText(success.setupUrl)).not.toBeInTheDocument();
  });
  it("keeps selectable URL after clipboard rejection", async () => {
    const user = await submit();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await user.click(await screen.findByRole("button", { name: "Copy link" }));
    await waitFor(() =>
      expect(copyFailed).toHaveBeenCalledWith("Couldn't copy. Select the link and copy it manually.")
    );
    expect(screen.getByText(success.setupUrl)).toBeVisible();
  });
  it("blocks duplicate requests and dismissal while pending", async () => {
    let finish!: (value: typeof success) => void;
    generate.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    const user = await submit();
    expect(screen.getByRole("button", { name: "Generate new link" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Generate new link" }));
    expect(generate).toHaveBeenCalledOnce();
    await act(async () => {
      finish(success);
    });
  });
  it("keeps unknown result locked across reopen until authoritative check, then requires explicit replacement", async () => {
    generate.mockRejectedValueOnce(new Error("lost"));
    check
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ state: "unfinished", userId: "target", setupExpiresAt: success.expiresAt });
    const user = await submit();
    await screen.findByRole("button", { name: "Check again" });
    expect(check).toHaveBeenCalledWith("target");
    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Generate new link: pending" }));
    expect(screen.queryByRole("button", { name: "Generate new link" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate replacement link" })).toBeEnabled());
    expect(generate).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Generate replacement link" }));
    await screen.findByRole("heading", { name: "New setup link ready" });
    expect(generate).toHaveBeenCalledTimes(2);
  });
  it.each(["completed", "missing"])("refreshes authoritative %s state and prevents issuance", async (state) => {
    generate.mockRejectedValueOnce(new Error("lost"));
    check.mockResolvedValue({ userId: "target", state });
    await submit();
    expect(
      await screen.findByText("Account changed. Users has been refreshed; no further link can be generated here.")
    ).toBeVisible();
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Generate replacement link" })).not.toBeInTheDocument();
    expect(notify).toHaveBeenCalledWith("Account changed. Users has been refreshed.");
  });
  it.each([
    [refusal(409, "conflict"), "Account changed. Users has been refreshed; no further link can be generated here."],
    [
      new ApiClientError(409, "conflict", "Refused.", undefined, undefined, undefined, undefined, true),
      "Account changed. Users has been refreshed; no further link can be generated here.",
    ],
    [refusal(403, "forbidden"), "Admin access changed. Users has been refreshed."],
  ])("locks the dialog on the refusal %#, refreshes Users and notifies", async (error, message) => {
    generate.mockRejectedValue(error);
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(refresh).toHaveBeenCalledOnce();
    expect(notify).toHaveBeenCalledOnce();
    expect(check).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Generate new link" })).not.toBeInTheDocument();
  });
  it("shows the server message for an unavailable origin and stays ready", async () => {
    generate.mockRejectedValue(refusal(503, "origin_unavailable", "Configure NEXTAUTH_URL."));
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Configure NEXTAUTH_URL.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate new link" })).toBeEnabled());
  });
  it.each(["app_unavailable", "retry_later"])("shows a retry message for %s and stays ready", async (code) => {
    generate.mockRejectedValue(refusal(503, code));
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't generate a link. Try again.");
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate new link" })).toBeEnabled());
    expect(refresh).not.toHaveBeenCalled();
  });
  it("checks the account after an unexpected server failure", async () => {
    generate.mockRejectedValue(refusal(500, "internal_error"));
    check.mockResolvedValue({ state: "unfinished", userId: "target" });
    await submit();
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate replacement link" })).toBeEnabled());
    expect(check).toHaveBeenCalledWith("target");
  });
  it("sends a lost session to sign-in without checking the account", async () => {
    generate.mockRejectedValue(refusal(401, "unauthenticated"));
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sign-in"));
    expect(check).not.toHaveBeenCalled();
  });
  it("sends a session lost during the account check to sign-in and stays uncertain", async () => {
    generate.mockRejectedValue(new Error("lost"));
    check.mockRejectedValue(refusal(401, "unauthenticated"));
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sign-in"));
    expect(await screen.findByRole("button", { name: "Check again" })).toBeVisible();
  });
});
