import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as navigation from "next/navigation";
const { preview, remove, success, info } = vi.hoisted(() => ({
  preview: vi.fn(),
  remove: vi.fn(),
  success: vi.fn(),
  info: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success, info } }));
vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: (endpoint: { path: string }, input: { params: { id: string }; body: { fingerprint?: string } }) =>
    endpoint.path.endsWith("/deletion") ? preview(input.params.id) : remove(input.params.id, input.body.fingerprint),
}));
import { DeleteAccountDialog } from "./delete-account-dialog";
import type { AdminDeletionPreview } from "@/data/types";
import { ApiClientError } from "@/lib/api/client";

function refusal(status: number, code: string, stale?: true) {
  return new ApiClientError(status, code, "Refused.", undefined, undefined, undefined, undefined, stale);
}
const STALE = () => refusal(409, "conflict", true);
const LAST_ADMIN = () => refusal(409, "conflict");
const FORBIDDEN = () => refusal(403, "forbidden");

const PREVIEW: AdminDeletionPreview = {
  userId: "target",
  username: "pat",
  setupComplete: true,
  transferredTripCount: 2,
  deletedTripCount: 1,
  fingerprint: "first-fingerprint",
};

describe("DeleteAccountDialog", () => {
  const refresh = vi.fn();
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh });
    preview.mockResolvedValue(PREVIEW);
    remove.mockResolvedValue({ userId: "target", username: "pat" });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  async function open(props: Partial<React.ComponentProps<typeof DeleteAccountDialog>> = {}) {
    render(<DeleteAccountDialog userId="target" username="pat" setupComplete isCurrentUser={false} {...props} />);
    const user = userEvent.setup();
    screen.getByRole("button", { name: "Delete account: pat" }).focus();
    await user.keyboard("{Enter}");
    return user;
  }
  const submit = () => screen.getByRole("button", { name: /^Delete account$/ });

  it("triggers from an icon-only 44px button with a titled, named label", () => {
    render(<DeleteAccountDialog userId="target" username="pat" setupComplete isCurrentUser={false} />);
    const trigger = screen.getByRole("button", { name: "Delete account: pat" });
    expect(trigger).toHaveAttribute("title", "Delete account");
    expect(trigger).toHaveClass("size-11");
    expect(trigger).toHaveTextContent("");
    expect(trigger.querySelector("svg")).toBeInTheDocument();
  });

  it("names the target, announces the check, and focuses Cancel first", async () => {
    let finish!: (value: unknown) => void;
    preview.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await open();

    expect(await screen.findByRole("status")).toHaveTextContent("Checking what deleting pat changes");
    expect(screen.getByText("Checking what deleting pat changes…")).toHaveClass("sr-only");
    expect(screen.getByRole("dialog")).toHaveTextContent("Are you sure you want to delete pat? This can't be undone.");
    expect(screen.getByRole("dialog", { name: "Delete account" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus());
    expect(submit()).toBeDisabled();
    expect(remove).not.toHaveBeenCalled();
    await act(async () => finish(PREVIEW));
  });

  it("shows aggregate outcomes only and enables deletion once reviewed", async () => {
    await open();

    expect(await screen.findByText(/2 trips will pass to the earliest manager or editor/)).toBeVisible();
    expect(screen.getByText(/1 trip with no manager or editor left will be deleted/)).toBeVisible();
    expect(submit()).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("2 trips will pass");
    expect(screen.getByRole("dialog")).not.toHaveTextContent("first-fingerprint");
    expect(preview).toHaveBeenCalledExactlyOnceWith("target");
  });

  it("adds no trip copy when the account owns no trips", async () => {
    preview.mockResolvedValue({ ...PREVIEW, transferredTripCount: 0, deletedTripCount: 0 });
    await open();

    await waitFor(() => expect(submit()).toBeEnabled());
    expect(screen.queryByText(/owns no trips/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("describes a pending account without trip detail it cannot have", async () => {
    preview.mockResolvedValue({ ...PREVIEW, setupComplete: false });
    await open({ setupComplete: false });

    expect(screen.getByRole("dialog", { name: "Delete unfinished account" })).toBeVisible();
    expect(screen.getByRole("dialog")).toHaveTextContent("Are you sure you want to delete pat? This can't be undone.");
  });

  it.each([
    ["a pending row whose account has since completed setup", false, true],
    ["a completed row whose account is somehow unfinished", true, false],
  ])("refreshes instead of reviewing %s", async (_label, rowSetupComplete, previewSetupComplete) => {
    preview.mockResolvedValue({ ...PREVIEW, setupComplete: previewSetupComplete });
    await open({ setupComplete: rowSetupComplete });

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(info).toHaveBeenCalledWith(expect.stringContaining("Account changed"));
    expect(remove).not.toHaveBeenCalled();
  });

  it("refreshes instead of renewing the review when the account changed state after review", async () => {
    remove.mockRejectedValueOnce(STALE());
    preview.mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce({ ...PREVIEW, setupComplete: false });
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(remove).toHaveBeenCalledOnce();
  });

  it("warns the signed-in admin that deleting themselves signs them out", async () => {
    await open({ isCurrentUser: true });

    expect(await screen.findByText("This is your account. You will be signed out.")).toBeVisible();
  });

  it("Escape dismisses an idle dialog and returns focus to the trigger", async () => {
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.getByRole("button", { name: "Delete account: pat" })).toHaveFocus());
    expect(remove).not.toHaveBeenCalled();
  });

  it("cancels without deleting", async () => {
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes with the reviewed fingerprint, refreshes Users and closes", async () => {
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(remove).toHaveBeenCalledWith("target", "first-fingerprint");
    expect(refresh).toHaveBeenCalledOnce();
    // The row disappears (or the admin is signed out), so no "Account deleted" toast.
    expect(success).not.toHaveBeenCalled();
  });

  it("uses the unfinished wording for a pending account", async () => {
    preview.mockResolvedValue({ ...PREVIEW, setupComplete: false });
    const user = await open({ setupComplete: false });
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(success).not.toHaveBeenCalled();
  });

  it("moves focus to the supplied target when the deleted row's trigger is gone", async () => {
    const target = document.createElement("ul");
    target.tabIndex = -1;
    document.body.append(target);
    const user = await open({ getFocusTargetAfterDelete: () => target });
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(target).toHaveFocus());
    target.remove();
  });

  it("shows the new outcome and needs a second confirmation when outcomes changed", async () => {
    remove.mockRejectedValueOnce(STALE());
    preview.mockResolvedValueOnce(PREVIEW).mockResolvedValueOnce({
      ...PREVIEW,
      transferredTripCount: 1,
      deletedTripCount: 2,
      fingerprint: "second-fingerprint",
    });
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent("Trips changed since you reviewed them");
    expect(screen.getByText(/1 trip will pass/)).toBeVisible();
    expect(screen.getByText(/2 trips with no manager or editor left will be deleted/)).toBeVisible();
    expect(remove).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();

    await user.click(submit());

    await waitFor(() => expect(remove).toHaveBeenLastCalledWith("target", "second-fingerprint"));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(success).not.toHaveBeenCalled();
  });

  it("blocks duplicate requests and dismissal while deleting", async () => {
    let finish!: (value: unknown) => void;
    remove.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());
    expect(screen.getByRole("button", { name: "Delete account" })).toBeDisabled();
    await user.keyboard("{Escape}");

    expect(screen.getByRole("dialog")).toBeVisible();
    expect(remove).toHaveBeenCalledOnce();
    await act(async () => finish({ userId: "target", username: "pat" }));
  });

  it.each([
    ["403 forbidden", FORBIDDEN, "Admin access changed"],
    ["a non-stale 409 (last admin)", LAST_ADMIN, "only finished admin"],
  ])("refreshes Users without claiming success when deleting returns %s", async (_label, failure, text) => {
    remove.mockRejectedValue(failure());
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(info).toHaveBeenCalledWith(expect.stringContaining(text));
    expect(success).not.toHaveBeenCalled();
  });

  it("refreshes Users when a stale delete cannot re-read the new outcome", async () => {
    remove.mockRejectedValue(STALE());
    preview.mockResolvedValueOnce(PREVIEW).mockRejectedValueOnce(STALE());
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(info).toHaveBeenCalledWith(expect.stringContaining("Account changed"));
  });

  it("sends a signed-out admin to the sign-in page instead of refreshing", async () => {
    remove.mockRejectedValue(refusal(401, "unauthenticated"));
    const push = vi.fn();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh, push });
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith("/sign-in"));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("follows the sign-out answer when the admin deleted their own account", async () => {
    remove.mockResolvedValue({ signedOut: true, redirectTo: "/sign-in" });
    const push = vi.fn();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh, push });
    const user = await open({ isCurrentUser: true });
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith("/sign-in"));
    expect(refresh).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith("target", "first-fingerprint");
  });

  it.each([
    ["app_unavailable", () => refusal(503, "app_unavailable")],
    ["retry_later", () => refusal(503, "retry_later")],
    ["deadline_exceeded", () => refusal(503, "deadline_exceeded")],
  ])("keeps the dialog open with an error when deleting returns %s", async (_code, failure) => {
    remove.mockRejectedValue(failure());
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't delete the account. Try again.");
    expect(refresh).not.toHaveBeenCalled();
    await waitFor(() => expect(submit()).toBeEnabled());
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Delete account: pat" }));
    expect(screen.queryByText("Couldn't delete the account. Try again.")).not.toBeInTheDocument();
  });

  it.each([
    ["never arrives", () => new ApiClientError(0, "network_error", "Could not reach the server.")],
    ["is a 500", () => refusal(500, "server_error")],
    ["is a proxy 502", () => refusal(502, "server_error")],
    ["is a proxy 504", () => refusal(504, "server_error")],
    ["is an unreadable 200", () => refusal(200, "server_error")],
  ])("refreshes Users and asks for review when the delete response %s", async (_label, failure) => {
    remove.mockRejectedValue(failure());
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(info).toHaveBeenCalledWith("Couldn't confirm the deletion. Review Users.");
    expect(success).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    ["forbidden", FORBIDDEN],
    ["last-admin", LAST_ADMIN],
    ["changed", STALE],
  ])("closes and refreshes when the review returns %s", async (_label, failure) => {
    preview.mockRejectedValue(failure());
    await open();

    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(remove).not.toHaveBeenCalled();
  });

  it.each([
    ["a retryable refusal", () => preview.mockRejectedValue(refusal(503, "retry_later"))],
    ["an unready app", () => preview.mockRejectedValue(refusal(503, "app_unavailable"))],
    ["a thrown error", () => preview.mockRejectedValue(new Error("down"))],
  ])("offers Try again, never deletion, when the review fails with %s", async (_label, arrange) => {
    arrange();
    const user = await open();

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't check what deleting this account changes.");
    expect(submit()).toBeDisabled();
    preview.mockResolvedValue(PREVIEW);
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText(/2 trips/)).toBeVisible();
    expect(submit()).toBeEnabled();
  });

  it("sends a signed-out admin to sign-in when the review itself is refused 401", async () => {
    preview.mockRejectedValue(refusal(401, "unauthenticated"));
    const push = vi.fn();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh, push });
    await open();

    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith("/sign-in"));
    expect(screen.queryByText("Couldn't check what deleting this account changes.")).not.toBeInTheDocument();
  });

  it("sends an MFA-enrollment 403 to enrollment, not an admin access change message", async () => {
    remove.mockRejectedValue(refusal(403, "mfa_enrollment_required"));
    const push = vi.fn();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh, push });
    const user = await open();
    await screen.findByText(/2 trips/);

    await user.click(submit());

    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith("/mfa-enrollment"));
    expect(info).not.toHaveBeenCalledWith(expect.stringContaining("Admin access changed"));
  });

  it("ignores a review that arrives after the dialog was closed", async () => {
    let fail!: (reason: unknown) => void;
    preview.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    const user = await open();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => fail(FORBIDDEN()));

    expect(refresh).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });
});
