import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiClientError } from "@/lib/api/client";
import { disableMfa, regenerateRecoveryCodes, signOutEverywhere } from "@/lib/api/contract/account-security";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
const api = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/api/client", async (original) => ({ ...(await original<typeof import("@/lib/api/client")>()), api }));

vi.mock("./mfa-enrollment", () => ({
  MfaEnrollment: ({ onEnrolled }: { onEnrolled: (codes: string[], signInPath: string) => void }) => (
    <button onClick={() => onEnrolled(["aaaaa-bbbbb"], "/sign-in?notice=from-server")}>Finish enrollment</button>
  ),
}));

vi.mock("./recovery-codes-dialog", () => ({
  RecoveryCodesDialog: ({ codes, onDone }: { codes: string[] | null; onDone: () => void }) =>
    codes ? (
      <div>
        <span>Codes: {codes.join(",")}</span>
        <button onClick={onDone}>I saved these</button>
      </div>
    ) : null,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    children,
    open,
    onOpenChange,
  }: {
    children: React.ReactNode;
    open: boolean;
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div role="dialog">
        {children}
        <button onClick={() => onOpenChange(false)}>Escape</button>
      </div>
    ) : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { ProfileSecuritySection } from "./security-section";

const ON = { enabled: true, enabledAt: "2026-10-01T12:00:00.000Z", recoveryCodesRemaining: 1 };
const OFF = { enabled: false, recoveryCodesRemaining: 0 };

async function openDialog(name: string) {
  const user = userEvent.setup();
  render(<ProfileSecuritySection status={ON} sessions={[]} encryptionConfigured />);
  await user.click(screen.getByRole("button", { name }));
  return user;
}

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>, submitName: string) {
  await user.type(screen.getByLabelText("Current password"), "pw");
  await user.type(screen.getByLabelText("Code from your app or a recovery code"), "123456");
  await user.click(screen.getByRole("button", { name: submitName }));
}

describe("ProfileSecuritySection", () => {
  beforeEach(() => vi.clearAllMocks());

  it("describes the off state in text and offers setup", () => {
    render(<ProfileSecuritySection status={OFF} sessions={[]} encryptionConfigured />);
    expect(screen.getByText("Two-factor authentication is off.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finish enrollment" })).toBeInTheDocument();
  });

  it("describes the on state with its date and remaining codes", () => {
    render(<ProfileSecuritySection status={ON} sessions={[]} encryptionConfigured />);
    expect(screen.getByText(/is on \(since Oct 1, 2026\)\. 1 recovery code left\./)).toBeInTheDocument();
  });

  it("pluralizes remaining codes and tolerates a missing date", () => {
    render(
      <ProfileSecuritySection
        status={{ enabled: true, recoveryCodesRemaining: 4 }}
        sessions={[]}
        encryptionConfigured
      />
    );
    expect(screen.getByText(/is on\. 4 recovery codes left\./)).toBeInTheDocument();
  });

  it("shows codes after enrollment, then signs in again once saved", async () => {
    const user = userEvent.setup();
    render(<ProfileSecuritySection status={OFF} sessions={[]} encryptionConfigured />);
    await user.click(screen.getByRole("button", { name: "Finish enrollment" }));
    expect(screen.getByText("Codes: aaaaa-bbbbb")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "I saved these" }));
    expect(router.push).toHaveBeenCalledWith("/sign-in?notice=from-server");
  });

  it("regenerates recovery codes after password and code", async () => {
    api.mockResolvedValue({ recoveryCodes: ["ccccc-ddddd"] });
    const user = await openDialog("Regenerate recovery codes");
    expect(screen.getByLabelText("Current password")).toHaveFocus();
    await fillAndSubmit(user, "Regenerate codes");

    expect(api).toHaveBeenCalledExactlyOnceWith(regenerateRecoveryCodes, {
      params: {},
      body: { password: "pw", code: "123456" },
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Codes: ccccc-ddddd")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "I saved these" }));
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it("shows a regenerate error inside the dialog", async () => {
    api.mockRejectedValue(
      new ApiClientError(422, "validation_failed", "Password or code is incorrect.", {
        code: ["Password or code is incorrect."],
      })
    );
    const user = await openDialog("Regenerate recovery codes");
    await fillAndSubmit(user, "Regenerate codes");
    expect(screen.getByRole("alert")).toHaveTextContent("Password or code is incorrect.");
    expect(screen.getByLabelText("Code from your app or a recovery code")).toHaveAttribute("aria-invalid", "true");
  });

  it("turns two-factor off after password and code", async () => {
    api.mockResolvedValue({ signedOut: true, redirectTo: "/sign-in?notice=mfa-disabled" });
    const user = await openDialog("Turn off two-factor authentication");
    expect(screen.getByRole("heading", { name: "Turn off two-factor authentication?" })).toBeInTheDocument();
    await fillAndSubmit(user, "Turn off");
    expect(api).toHaveBeenCalledExactlyOnceWith(disableMfa, {
      params: {},
      body: { password: "pw", code: "123456" },
    });
    expect(router.push).toHaveBeenCalledWith("/sign-in?notice=mfa-disabled");
  });

  it("shows the refusal message when disabling is refused for the policy", async () => {
    api.mockRejectedValue(
      new ApiClientError(409, "conflict", "Two-factor authentication is required for your account.")
    );
    const user = await openDialog("Turn off two-factor authentication");
    await fillAndSubmit(user, "Turn off");
    expect(screen.getByRole("alert")).toHaveTextContent("required for your account");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("sends the user to sign in when the session is gone", async () => {
    api.mockRejectedValue(new ApiClientError(401, "unauthenticated", "Sign in to continue."));
    const user = await openDialog("Regenerate recovery codes");
    await fillAndSubmit(user, "Regenerate codes");
    expect(router.push).toHaveBeenCalledWith("/sign-in");
  });

  it("shows a generic message for an unexpected failure", async () => {
    api.mockRejectedValue(new Error("network down"));
    const user = await openDialog("Turn off two-factor authentication");
    await fillAndSubmit(user, "Turn off");
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
  });

  it("goes to sign-in when the disable's success body cannot be read, since two-factor is already off", async () => {
    api.mockResolvedValue({});
    const user = await openDialog("Turn off two-factor authentication");
    await fillAndSubmit(user, "Turn off");
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/sign-in");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("goes to sign-in when the disable's success body is not JSON", async () => {
    api.mockRejectedValue(new ApiClientError(200, "server_error", "Could not save changes. Try again."));
    const user = await openDialog("Turn off two-factor authentication");
    await fillAndSubmit(user, "Turn off");
    expect(router.push).toHaveBeenCalledExactlyOnceWith("/sign-in");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps an unreadable regenerate answer in the dialog, since the session is still live", async () => {
    api.mockRejectedValue(new ApiClientError(200, "server_error", "Could not save changes. Try again."));
    const user = await openDialog("Regenerate recovery codes");
    await fillAndSubmit(user, "Regenerate codes");
    expect(screen.getByRole("alert")).toHaveTextContent("Could not save changes.");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("shows a disable error inside the dialog", async () => {
    api.mockRejectedValue(new ApiClientError(429, "locked_out", "Too many attempts. Try again later."));
    const user = await openDialog("Turn off two-factor authentication");
    await fillAndSubmit(user, "Turn off");
    expect(screen.getByRole("alert")).toHaveTextContent("Too many attempts");
  });

  it("keeps submit disabled until both fields are filled", async () => {
    await openDialog("Turn off two-factor authentication");
    expect(screen.getByRole("button", { name: "Turn off" })).toBeDisabled();
  });

  it("returns focus to the trigger when the dialog is cancelled or dismissed", async () => {
    const user = await openDialog("Turn off two-factor authentication");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(screen.getByRole("button", { name: "Turn off two-factor authentication" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Regenerate recovery codes" }));
    await user.click(screen.getByRole("button", { name: "Escape" }));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(screen.getByRole("button", { name: "Regenerate recovery codes" })).toHaveFocus();
  });

  it("explains that two-factor needs the server's encryption key instead of offering setup", () => {
    render(<ProfileSecuritySection status={OFF} sessions={[]} encryptionConfigured={false} />);
    expect(screen.getByText(/needs DATA_ENCRYPTION_KEY set on the server/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Finish enrollment" })).not.toBeInTheDocument();
  });

  it("lists browsers and apps together", () => {
    render(
      <ProfileSecuritySection
        status={OFF}
        sessions={[
          {
            id: "session-1",
            label: "Firefox on Linux",
            client: "web",
            lastUsedAt: "2026-10-21T12:00:00.000Z",
            isCurrent: true,
          },
          {
            id: "session-2",
            label: "Arrivo iOS",
            client: "app",
            lastUsedAt: "2026-10-20T12:00:00.000Z",
            isCurrent: false,
          },
        ]}
        encryptionConfigured
      />
    );
    const list = screen.getByRole("list", { name: "Your sessions" });
    expect(list).toHaveTextContent("Firefox on Linux");
    expect(list).toHaveTextContent("Arrivo iOS");
  });

  it("signs out all devices", async () => {
    api.mockResolvedValue({ signedOut: true, redirectTo: "/sign-in?notice=signed-out-everywhere" });
    const user = userEvent.setup();
    render(<ProfileSecuritySection status={OFF} sessions={[]} encryptionConfigured />);
    await user.click(screen.getByRole("button", { name: "Sign out all devices" }));
    expect(api).toHaveBeenCalledExactlyOnceWith(signOutEverywhere, { params: {}, body: {} });
    expect(router.push).toHaveBeenCalledWith("/sign-in?notice=signed-out-everywhere");
    expect(router.refresh).not.toHaveBeenCalled();
  });
});

it("explains required MFA and prevents disabling", () => {
  render(
    <ProfileSecuritySection
      status={{ enabled: true, recoveryCodesRemaining: 10 }}
      sessions={[]}
      encryptionConfigured
      mfaRequired
    />
  );
  expect(screen.getByRole("button", { name: "Turn off two-factor authentication" })).toBeDisabled();
  expect(screen.getByText("Two-factor authentication is required for your account.")).toBeVisible();
});
