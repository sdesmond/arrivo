import * as React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  startMfaEnrollment: vi.fn(),
  confirmMfaEnrollment: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/lib/api/client", async (original) => ({
  ...(await original<typeof import("@/lib/api/client")>()),
  api: (endpoint: { path: string }, input: { body: unknown }) =>
    endpoint.path === "/api/v1/me/mfa" ? mocks.startMfaEnrollment(input) : mocks.confirmMfaEnrollment(input.body),
}));
vi.mock("sonner", () => ({ toast: mocks.toast }));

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
      <div role="dialog" aria-labelledby="dialog-title">
        {children}
        <button onClick={() => onOpenChange(false)}>Escape</button>
      </div>
    ) : null,
  DialogContent: ({
    children,
    initialFocus,
  }: {
    children: React.ReactNode;
    initialFocus?: React.RefObject<HTMLElement | null>;
  }) => {
    React.useEffect(() => initialFocus?.current?.focus(), [initialFocus]);
    return <div>{children}</div>;
  },
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2 id="dialog-title">{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import { MfaEnrollment } from "./mfa-enrollment";
import { ApiClientError } from "@/lib/api/client";
import { stubPlainHttpClipboard } from "@/test-utils/plain-http-clipboard";

const ENDED = { signedOut: true, redirectTo: "/sign-in?notice=mfa-enabled" };
const refusal = (status: number, code: string, message: string, fields?: Record<string, string[]>) =>
  new ApiClientError(status, code, message, fields);
const SETUP = { secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", qrDataUrl: "data:image/png;base64,QR" };

async function openSetup() {
  const user = userEvent.setup();
  const onEnrolled = vi.fn();
  mocks.startMfaEnrollment.mockResolvedValue(SETUP);
  render(<MfaEnrollment onEnrolled={onEnrolled} />);
  await user.click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
  // startMfaEnrollment resolves inside a transition; wait for the dialog rather than racing it.
  await screen.findByRole("dialog");
  await screen.findByRole("button", { name: "Turn on" });
  return { user, onEnrolled };
}

describe("MfaEnrollment", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows the QR code with alt text, the manual key and a labeled code field in a dialog", async () => {
    await openSetup();
    const dialog = screen.getByRole("dialog", { name: "Set up two-factor authentication" });
    expect(within(dialog).getByAltText("QR code for your authenticator app")).toHaveAttribute("src", SETUP.qrDataUrl);
    expect(within(dialog).getByTestId("mfa-setup-key")).toHaveTextContent(SETUP.secret);
    expect(within(dialog).getByLabelText("Code from your app")).toHaveFocus();
    // The start button stays put behind the dialog, so the page doesn't reflow.
    expect(screen.getByRole("button", { name: "Set up two-factor authentication" })).toBeInTheDocument();
  });

  it("cancels when the dialog is dismissed and returns focus to the start button", async () => {
    const { user } = await openSetup();
    await user.click(screen.getByRole("button", { name: "Escape" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(screen.getByRole("button", { name: "Set up two-factor authentication" })).toHaveFocus();
    expect(mocks.confirmMfaEnrollment).not.toHaveBeenCalled();
  });

  it("shows a failed restart's error inline after a cancelled setup", async () => {
    const { user } = await openSetup();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    mocks.startMfaEnrollment.mockRejectedValue(refusal(409, "conflict", "Two-factor authentication is already on."));
    await user.click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already on");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("stays open if dismissed while the code is being checked", async () => {
    const { user, onEnrolled } = await openSetup();
    let resolveConfirm: (value: typeof ENDED & { recoveryCodes: string[] }) => void = () => {};
    mocks.confirmMfaEnrollment.mockReturnValue(new Promise((resolve) => (resolveConfirm = resolve)));
    await user.type(screen.getByLabelText("Code from your app"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    await user.click(screen.getByRole("button", { name: "Escape" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await act(async () => resolveConfirm({ ...ENDED, recoveryCodes: ["aaaaa-bbbbb"] }));
    expect(onEnrolled).toHaveBeenCalledWith(["aaaaa-bbbbb"], "/sign-in?notice=mfa-enabled");
  });

  it("shows an error when setup can't start", async () => {
    const user = userEvent.setup();
    mocks.startMfaEnrollment.mockRejectedValue(refusal(409, "conflict", "Two-factor authentication is already on."));
    render(<MfaEnrollment onEnrolled={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
    expect(screen.getByRole("alert")).toHaveTextContent("already on");
  });

  it("keeps Turn on disabled until six characters are entered", async () => {
    const { user } = await openSetup();
    const turnOn = screen.getByRole("button", { name: "Turn on" });
    expect(turnOn).toBeDisabled();
    await user.type(screen.getByLabelText("Code from your app"), "123456");
    expect(turnOn).toBeEnabled();
  });

  it("accepts a pasted code with a space", async () => {
    const { user } = await openSetup();
    mocks.confirmMfaEnrollment.mockResolvedValue({ ...ENDED, recoveryCodes: ["aaaaa-bbbbb"] });
    await user.type(screen.getByLabelText("Code from your app"), "123 456");
    const turnOn = screen.getByRole("button", { name: "Turn on" });
    expect(turnOn).toBeEnabled();
    await user.click(turnOn);
    expect(mocks.confirmMfaEnrollment).toHaveBeenCalledWith({ code: "123 456" });
  });

  it("keeps Turn on disabled for anything but six digits", async () => {
    const { user } = await openSetup();
    await user.type(screen.getByLabelText("Code from your app"), "12345a");
    expect(screen.getByRole("button", { name: "Turn on" })).toBeDisabled();
  });

  it("reports a wrong code inline", async () => {
    const { user, onEnrolled } = await openSetup();
    mocks.confirmMfaEnrollment.mockRejectedValue(
      refusal(422, "validation_failed", "Check the submitted fields.", { code: ["That code didn't work."] })
    );
    await user.type(screen.getByLabelText("Code from your app"), "000000");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(screen.getByRole("alert")).toHaveTextContent("That code didn't work.");
    expect(screen.getByLabelText("Code from your app")).toHaveAttribute("aria-invalid", "true");
    expect(onEnrolled).not.toHaveBeenCalled();
  });

  it("hands the recovery codes up once the code is accepted", async () => {
    const { user, onEnrolled } = await openSetup();
    mocks.confirmMfaEnrollment.mockResolvedValue({ ...ENDED, recoveryCodes: ["aaaaa-bbbbb"] });
    await user.type(screen.getByLabelText("Code from your app"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(mocks.confirmMfaEnrollment).toHaveBeenCalledWith({ code: "123456" });
    expect(onEnrolled).toHaveBeenCalledWith(["aaaaa-bbbbb"], "/sign-in?notice=mfa-enabled");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("falls back to sign-in when the server's redirect is not a same-site path", async () => {
    const { user, onEnrolled } = await openSetup();
    mocks.confirmMfaEnrollment.mockResolvedValue({
      ...ENDED,
      redirectTo: "//evil.example",
      recoveryCodes: ["aaaaa-bbbbb"],
    });
    await user.type(screen.getByLabelText("Code from your app"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(onEnrolled).toHaveBeenCalledWith(["aaaaa-bbbbb"], "/sign-in");
  });

  it("falls back to a generic error when confirm fails without an API error", async () => {
    const { user } = await openSetup();
    mocks.confirmMfaEnrollment.mockRejectedValue(new Error("boom"));
    await user.type(screen.getByLabelText("Code from your app"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong.");
  });

  it("shows a non-field error's message and does not navigate on success", async () => {
    const { user, onEnrolled } = await openSetup();
    mocks.confirmMfaEnrollment.mockRejectedValueOnce(
      refusal(429, "locked_out", "Too many attempts. Try again in 2 minutes.")
    );
    await user.type(screen.getByLabelText("Code from your app"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Too many attempts");
    mocks.confirmMfaEnrollment.mockResolvedValueOnce({ ...ENDED, recoveryCodes: ["aaaaa-bbbbb"] });
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(onEnrolled).toHaveBeenCalledWith(["aaaaa-bbbbb"], "/sign-in?notice=mfa-enabled");
    expect(push).not.toHaveBeenCalled();
  });

  it("closes and sends a signed-out confirm to sign-in", async () => {
    const { user, onEnrolled } = await openSetup();
    mocks.confirmMfaEnrollment.mockRejectedValue(refusal(401, "unauthenticated", "Sign in to continue."));
    await user.type(screen.getByLabelText("Code from your app"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(push).toHaveBeenCalledWith("/sign-in");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onEnrolled).not.toHaveBeenCalled();
  });

  it("sends a signed-out start to sign-in", async () => {
    const user = userEvent.setup();
    mocks.startMfaEnrollment.mockRejectedValue(refusal(401, "unauthenticated", "Sign in to continue."));
    render(<MfaEnrollment onEnrolled={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
    expect(push).toHaveBeenCalledWith("/sign-in");
  });

  it("sends a start that still owes enrollment to the enrollment page", async () => {
    const user = userEvent.setup();
    mocks.startMfaEnrollment.mockRejectedValue(refusal(403, "mfa_enrollment_required", "Set up two-factor first."));
    render(<MfaEnrollment onEnrolled={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
    expect(push).toHaveBeenCalledWith("/mfa-enrollment");
  });

  it("closes and sends a confirm that still owes enrollment to the enrollment page", async () => {
    const { user, onEnrolled } = await openSetup();
    mocks.confirmMfaEnrollment.mockRejectedValue(refusal(403, "mfa_enrollment_required", "Set up two-factor first."));
    await user.type(screen.getByLabelText("Code from your app"), "123456");
    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(push).toHaveBeenCalledWith("/mfa-enrollment");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(onEnrolled).not.toHaveBeenCalled();
  });

  it("copies the setup key", async () => {
    const { user } = await openSetup();
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
    const copy = screen.getByRole("button", { name: "Copy key" });
    // An icon button trailing the key: titled for pointer users, 44×44 (size-11) for touch.
    expect(copy).toHaveAttribute("title", "Copy key");
    expect(copy).toHaveTextContent("");
    expect(copy).toHaveClass("size-11");
    await user.click(copy);
    expect(writeText).toHaveBeenCalledWith(SETUP.secret);
    expect(mocks.toast.success).toHaveBeenCalledWith("Copied to clipboard");
  });

  it("copies the setup key through the fallback when the Clipboard API is unavailable", async () => {
    const { user } = await openSetup();
    const { execCommand, restore } = stubPlainHttpClipboard();
    try {
      await user.click(screen.getByRole("button", { name: "Copy key" }));
      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(mocks.toast.success).toHaveBeenCalledWith("Copied to clipboard");
      expect(mocks.toast.error).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it("tells the user when copying the key fails", async () => {
    const { user } = await openSetup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    await user.click(screen.getByRole("button", { name: "Copy key" }));
    expect(mocks.toast.error).toHaveBeenCalled();
  });

  it("cancels back to the start button", async () => {
    const { user } = await openSetup();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Set up two-factor authentication" })).toBeInTheDocument();
    expect(screen.queryByAltText("QR code for your authenticator app")).not.toBeInTheDocument();
  });
});

it("shows enrollment refusal without invoking the callback", async () => {
  mocks.startMfaEnrollment.mockRejectedValue(
    refusal(503, "mfa_policy_unavailable", "Two-factor policy is unavailable.")
  );
  const onEnrolled = vi.fn();
  render(<MfaEnrollment onEnrolled={onEnrolled} />);
  await userEvent.click(screen.getByRole("button", { name: "Set up two-factor authentication" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Two-factor policy is unavailable.");
  expect(onEnrolled).not.toHaveBeenCalled();
});
