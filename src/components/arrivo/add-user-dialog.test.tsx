import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as navigation from "next/navigation";
import { toast } from "sonner";

const { create, check } = vi.hoisted(() => ({ create: vi.fn(), check: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: (endpoint: { path: string }, input: { body: { username: string } }) =>
    endpoint.path === "/api/v1/admin/users/availability" ? check(input.body.username) : create(input.body.username),
}));
import { ApiClientError } from "@/lib/api/client";
import { AddUserDialog } from "./add-user-dialog";

const success = {
  userId: "new",
  username: "alex.q",
  setupUrl: "https://arrivo.example/account-setup/open?token=sample",
  expiresAt: "2026-10-29T12:00:00.000Z",
} as const;
const refusal = (status: number, code: string, message = "Refused.") => new ApiClientError(status, code, message);
describe("AddUserDialog", () => {
  const refresh = vi.fn();
  const push = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh, push });
    create.mockResolvedValue(success);
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  async function open() {
    render(<AddUserDialog />);
    const user = userEvent.setup();
    screen.getByRole("button", { name: "Add User" }).focus();
    await user.keyboard("{Enter}");
    return user;
  }
  async function submit(username = " Alex.Q ") {
    const user = await open();
    await user.type(screen.getByRole("textbox", { name: "Username" }), username);
    await user.click(screen.getByRole("button", { name: "Create account" }));
    return user;
  }
  it("validates locally and associates errors without a request", async () => {
    await submit("a!");
    expect(screen.getByLabelText("Username")).toHaveAccessibleDescription("Username must be 3–30 characters.");
    expect(create).not.toHaveBeenCalled();
  });
  it("normalizes creation, focuses result, copies, and clears result on close/reopen", async () => {
    const user = await submit();
    const heading = await screen.findByRole("heading", { name: "Account created. Share this setup link." });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(create).toHaveBeenCalledWith("alex.q");
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByText(success.setupUrl)).toHaveClass("select-text");
    expect(screen.getByText(new Date(success.expiresAt).toLocaleString(), { exact: false })).toBeVisible();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(success.setupUrl);
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Copied to clipboard"));
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add User" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Add User" }));
    expect(screen.getByLabelText("Username")).toHaveValue("");
    expect(screen.queryByText(success.setupUrl)).not.toBeInTheDocument();
  });
  it.each(["missing", "rejected"])("retains selectable URL when clipboard is %s", async (mode) => {
    const user = await submit();
    if (mode === "missing") vi.stubGlobal("navigator", { ...navigator, clipboard: undefined });
    else vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("private"));
    await user.click(await screen.findByRole("button", { name: "Copy link" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Couldn't copy. Select the link and copy it manually.")
    );
    expect(screen.getByText(success.setupUrl)).toBeVisible();
    vi.unstubAllGlobals();
  });
  it.each([
    ["a taken username", refusal(409, "conflict"), "That username is already taken.", 0],
    [
      "an invalid username with the server's reason",
      new ApiClientError(422, "validation_failed", "Check the submitted fields.", {
        username: ["Usernames can't start with a dot."],
      }),
      "Usernames can't start with a dot.",
      0,
    ],
    [
      "an invalid username without a field reason",
      new ApiClientError(422, "validation_failed", "Check the submitted fields.", { body: ["Bad JSON."] }),
      "Enter a valid username.",
      0,
    ],
    [
      "a missing link origin",
      refusal(503, "origin_unavailable", "Configure NEXTAUTH_URL."),
      "Configure NEXTAUTH_URL.",
      0,
    ],
    ["lost admin access", refusal(403, "forbidden"), "Couldn't create the account. Try again.", 1],
    ["an unready app", refusal(503, "app_unavailable"), "Couldn't create the account. Try again.", 1],
    ["a busy app", refusal(503, "retry_later"), "Couldn't create the account. Try again.", 1],
  ])("keeps %s editable with safe feedback", async (_name, error, message, refreshes) => {
    create.mockRejectedValue(error);
    await submit();
    expect(screen.getByLabelText("Username")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Username")).toHaveAccessibleDescription(message);
    await waitFor(() => expect(screen.getByRole("button", { name: "Create account" })).toBeEnabled());
    expect(refresh).toHaveBeenCalledTimes(refreshes);
    expect(check).not.toHaveBeenCalled();
  });
  it("sends a lost session to sign-in without checking the account", async () => {
    create.mockRejectedValue(refusal(401, "unauthenticated"));
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sign-in"));
    expect(check).not.toHaveBeenCalled();
  });
  it("sends a session that needs MFA enrollment to enrollment", async () => {
    create.mockRejectedValue(refusal(403, "mfa_enrollment_required"));
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/mfa-enrollment"));
  });
  it.each([
    ["a network failure", new ApiClientError(0, "network_error", "Could not reach the server.")],
    ["a server error", refusal(500, "server_error")],
  ])("checks the account after %s", async (_name, error) => {
    create.mockRejectedValue(error);
    check.mockResolvedValue({ available: true });
    await submit();
    expect(await screen.findByText("No account found. You can retry creation.")).toBeVisible();
    expect(check).toHaveBeenCalledWith("alex.q");
  });
  it("blocks dismissal while creating and checking, then blocks repeated create when found", async () => {
    let rejectCreation!: (error: Error) => void;
    let finishCheck!: (result: { available: boolean }) => void;
    create.mockReturnValue(
      new Promise((resolve, reject) => {
        rejectCreation = reject;
      })
    );
    check.mockReturnValue(
      new Promise((resolve) => {
        finishCheck = resolve;
      })
    );
    const user = await submit();
    expect(screen.getByRole("button", { name: "Create account" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Create account" })).toHaveAttribute("aria-busy", "true");
    await user.keyboard("{Escape}");
    await user.click(document.querySelector('[data-slot="dialog-overlay"]')!);
    expect(screen.getByRole("dialog")).toBeVisible();
    await act(async () => {
      rejectCreation(new Error("private"));
    });
    expect(screen.getByRole("button", { name: "Create account" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Create account" })).toHaveAttribute("aria-busy", "true");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    await act(async () => {
      finishCheck({ available: false });
    });
    expect(await screen.findByText("Account exists; link unavailable. Review Users before continuing.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();
    expect(check).toHaveBeenCalledWith("alex.q");
    expect(create).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
  });
  it("only allows explicit retry after authoritative absence", async () => {
    create.mockRejectedValueOnce(new Error("private"));
    check.mockResolvedValue({ available: true });
    const user = await submit();
    expect(await screen.findByText("No account found. You can retry creation.")).toBeVisible();
    expect(create).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Retry creation" }));
    expect(await screen.findByRole("heading", { name: "Account created. Share this setup link." })).toBeVisible();
    expect(create).toHaveBeenCalledTimes(2);
  });
  it("keeps creation locked after failed checking until Check again confirms absence", async () => {
    create.mockRejectedValue(new Error("private"));
    check.mockRejectedValueOnce(new Error("private")).mockResolvedValue({ available: true });
    const user = await submit();
    expect(
      await screen.findByText("Result uncertain. Check again before trying to create this account.")
    ).toBeVisible();
    expect(screen.getByLabelText("Username")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry creation" })).toBeEnabled());
    expect(create).toHaveBeenCalledOnce();
  });
  it("sends a session lost while checking to sign-in", async () => {
    create.mockRejectedValue(new Error("private"));
    check.mockRejectedValue(refusal(401, "unauthenticated"));
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/sign-in"));
  });
  it.each(["Cancel", "Escape"])(
    "preserves uncertain username and creation lock after %s and reopen",
    async (dismissal) => {
      create.mockRejectedValueOnce(new Error("private"));
      check.mockRejectedValueOnce(new Error("private")).mockResolvedValue({ available: true });
      const user = await submit();
      await screen.findByText("Result uncertain. Check again before trying to create this account.");
      if (dismissal === "Cancel") await user.click(screen.getByRole("button", { name: "Cancel" }));
      else await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await user.click(screen.getByRole("button", { name: "Add User" }));
      expect(screen.getByLabelText("Username")).toHaveValue("alex.q");
      expect(screen.getByLabelText("Username")).toBeDisabled();
      expect(screen.getByText("Result uncertain. Check again before trying to create this account.")).toBeVisible();
      expect(screen.queryByRole("button", { name: "Create account" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
      expect(create).toHaveBeenCalledOnce();
      expect(check).toHaveBeenCalledOnce();
      await user.click(screen.getByRole("button", { name: "Check again" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Retry creation" })).toBeEnabled());
      expect(check).toHaveBeenLastCalledWith("alex.q");
      expect(create).toHaveBeenCalledOnce();
    }
  );
});
