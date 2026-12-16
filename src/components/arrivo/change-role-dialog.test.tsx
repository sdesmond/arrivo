import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as navigation from "next/navigation";
import { Button } from "@/components/ui/button";
const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", async (original) => ({ ...(await original<typeof import("@/lib/api/client")>()), api }));
import { ApiClientError } from "@/lib/api/client";
import { changeUserRole } from "@/lib/api/contract/admin";
import { ChangeRoleDialog } from "./change-role-dialog";
const account = {
  id: "target",
  username: "amy",
  role: "admin" as const,
  setupComplete: true,
  isLastCompletedAdmin: false,
};
function failure(status: number, code: string, message = "Server said no.") {
  return new ApiClientError(status, code, message);
}
describe("ChangeRoleDialog", () => {
  const refresh = vi.fn();
  const push = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(navigation, "useRouter").mockReturnValue({ ...navigation.useRouter(), refresh, push });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });
  function show() {
    render(
      <ChangeRoleDialog user={account} onSuccess={vi.fn()}>
        <Button>Remove admin: amy</Button>
      </ChangeRoleDialog>
    );
  }
  it("keeps pending confirmation open through Escape and backdrop until failure is visible", async () => {
    let finish!: (error: Error) => void;
    api.mockReturnValue(
      new Promise((_resolve, reject) => {
        finish = reject;
      })
    );
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Remove admin: amy" }));
    await user.click(screen.getByRole("button", { name: "Remove admin" }));
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeVisible();
    await user.click(document.querySelector('[data-slot="dialog-overlay"]')!);
    expect(screen.getByRole("dialog")).toBeVisible();
    await act(async () => {
      finish(failure(503, "retry_later"));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save. Try again.");
  });
  it("sends the role change through the API for the user", async () => {
    api.mockResolvedValue({ userId: "target", role: "member", changed: true });
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Remove admin: amy" }));
    await user.click(screen.getByRole("button", { name: "Remove admin" }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith(changeUserRole, { params: { id: "target" }, body: { role: "member" } })
    );
  });
  it("shows safe copy for an error that is not an API failure", async () => {
    api.mockRejectedValue(new TypeError("boom"));
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Remove admin: amy" }));
    await user.click(screen.getByRole("button", { name: "Remove admin" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't save. Try again.");
    expect(screen.queryByText("boom")).not.toBeInTheDocument();
  });
  it.each([
    ["unauthenticated", "/sign-in"],
    ["mfa_enrollment_required", "/mfa-enrollment"],
  ])("sends %s to %s without an error", async (code, path) => {
    api.mockRejectedValue(failure(401, code));
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Remove admin: amy" }));
    await user.click(screen.getByRole("button", { name: "Remove admin" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(path));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("focuses Cancel on demotion and restores trigger focus on Escape and Cancel", async () => {
    show();
    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Remove admin: amy" });
    trigger.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(api).not.toHaveBeenCalled();
  });
  it("opens without a trigger when controlled, reports close on Cancel, and returns focus to the given target", async () => {
    const onOpenChange = vi.fn();
    const onSuccess = vi.fn();
    api.mockResolvedValue({ userId: "target", role: "member", changed: true });
    const target = document.createElement("button");
    document.body.appendChild(target);
    const view = render(
      <ChangeRoleDialog
        user={account}
        onSuccess={onSuccess}
        open={false}
        onOpenChange={onOpenChange}
        getFocusTargetOnClose={() => target}
      />
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    view.rerender(
      <ChangeRoleDialog
        user={account}
        onSuccess={onSuccess}
        open
        onOpenChange={onOpenChange}
        getFocusTargetOnClose={() => target}
      />
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(api).not.toHaveBeenCalled();
    view.rerender(
      <ChangeRoleDialog
        user={account}
        onSuccess={onSuccess}
        open={false}
        onOpenChange={onOpenChange}
        getFocusTargetOnClose={() => target}
      />
    );
    await waitFor(() => expect(target).toHaveFocus());
    view.rerender(<ChangeRoleDialog user={account} onSuccess={onSuccess} open onOpenChange={onOpenChange} />);
    await user.click(await screen.findByRole("button", { name: "Remove admin" }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith("member"));
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    target.remove();
  });
  it.each([
    [409, "conflict", "Make another user an admin first.", "Make another user an admin first.", 0],
    [422, "validation_failed", "Choose a valid role.", "Couldn't save. Try again.", 0],
    [404, "not_found", "That user no longer exists.", "Couldn't save. Try again.", 1],
    [403, "forbidden", "No.", "Couldn't save. Try again.", 1],
    [403, "forbidden", "Request origin is not allowed.", "Couldn't save. Try again.", 1],
    [403, "future_refusal", "A code not sent today.", "Couldn't save. Try again.", 0],
    [404, "route_missing", "Gone.", "Couldn't save. Try again.", 0],
    [409, "retry_later", "Busy, retry.", "Couldn't save. Try again.", 0],
    [503, "retry_later", "Busy.", "Couldn't save. Try again.", 0],
  ])("keeps dialog open for %i %s with safe copy", async (status, code, message, shown, refreshes) => {
    api.mockRejectedValue(failure(status, code, message));
    show();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Remove admin: amy" }));
    await user.click(screen.getByRole("button", { name: "Remove admin" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(shown);
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(refresh).toHaveBeenCalledTimes(refreshes);
  });
});
