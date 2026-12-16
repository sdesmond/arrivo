import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PASSWORD_POLICY, type PasswordPolicy } from "@/data/types";
import { ApiClientError } from "@/lib/api/client";
import { completeAdminRecovery } from "@/lib/api/contract/admin-recovery";
import { AdminRecoveryForm } from "./form";
import { stubPlainHttpClipboard } from "@/test-utils/plain-http-clipboard";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

const PROPS = {
  onUnavailable: vi.fn(),
  secret: "JBSWY3DPEHPK3PXP",
  qrDataUrl: "data:image/png;base64,AAAA",
  policy: DEFAULT_PASSWORD_POLICY,
};

describe("AdminRecoveryForm", () => {
  it("labels every field, gives the QR alt text and offers the setup key", () => {
    render(<AdminRecoveryForm {...PROPS} />);
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("Confirm password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("Code from your app")).toHaveAttribute("autocomplete", "one-time-code");
    expect(screen.getByAltText("QR code for your authenticator app")).toBeVisible();
    expect(screen.getByTestId("recovery-setup-key")).toHaveTextContent(PROPS.secret);
    expect(screen.getByRole("button", { name: "Copy key" })).toHaveAttribute("title", "Copy key");
    expect(screen.getByRole("button", { name: "Recover account" })).toBeVisible();
  });

  it.each([
    ["password", "Password"],
    ["confirmPassword", "Confirm password"],
    ["code", "Code from your app"],
  ] as const)("shows an alert and focuses the %s field on error", async (field, label) => {
    api.mockRejectedValueOnce(
      new ApiClientError(422, "validation_failed", "Something is wrong.", { [field]: ["Something is wrong."] })
    );
    render(<AdminRecoveryForm {...PROPS} />);
    await userEvent.click(screen.getByRole("button", { name: "Recover account" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something is wrong.");
    await waitFor(() => expect(screen.getByLabelText(label, { exact: true })).toHaveFocus());
    expect(screen.getByLabelText(label, { exact: true })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(label, { exact: true }).getAttribute("aria-describedby")).toContain("recovery-error");
  });

  describe("password checklist", () => {
    const strict: PasswordPolicy = { ...DEFAULT_PASSWORD_POLICY, minUppercase: 1, minNumbers: 1 };

    it("lists the active requirements before typing and links them to the password field", () => {
      render(<AdminRecoveryForm {...PROPS} policy={strict} />);
      const list = screen.getByRole("list");
      expect(list).toHaveTextContent("At least 1 uppercase letter");
      expect(list).toHaveTextContent("At least 1 number");
      expect(list.querySelector("svg")).toBeNull();
      expect(screen.getByLabelText("Password", { exact: true })).toHaveAttribute(
        "aria-describedby",
        expect.stringContaining(list.id)
      );
      expect(screen.getByLabelText("Password", { exact: true })).not.toHaveAttribute("minlength");
    });

    it("checks and unchecks live without ever showing an X", async () => {
      const user = userEvent.setup();
      const { container } = render(<AdminRecoveryForm {...PROPS} policy={strict} />);
      await user.type(screen.getByLabelText("Password", { exact: true }), "Abcdefg1");
      expect(screen.getByRole("list").querySelectorAll("svg")).toHaveLength(3);
      await user.type(screen.getByLabelText("Password", { exact: true }), "{Backspace}");
      expect(screen.getByRole("list").querySelectorAll("svg")).toHaveLength(1);
      expect(container.querySelector(".lucide-x, .lucide-circle-x")).toBeNull();
    });

    it("refreshes from the rules a refused submission returns", async () => {
      api.mockRejectedValueOnce(
        new ApiClientError(
          422,
          "validation_failed",
          "Password must be 12 to 20 characters.",
          { password: ["Password must be 12 to 20 characters."] },
          undefined,
          undefined,
          { ...DEFAULT_PASSWORD_POLICY, minLength: 12 }
        )
      );
      render(<AdminRecoveryForm {...PROPS} />);
      await userEvent.click(screen.getByRole("button", { name: "Recover account" }));
      await waitFor(() => expect(screen.getByRole("list")).toHaveTextContent("12 to 20 characters"));
    });
  });

  it("swaps to the recovery codes, focused on their heading, once the API returns them", async () => {
    api.mockResolvedValueOnce({ recoveryCodes: ["aaaaa-bbbbb", "ccccc-ddddd"] });
    render(<AdminRecoveryForm {...PROPS} />);
    await userEvent.click(screen.getByRole("button", { name: "Recover account" }));
    expect(api).toHaveBeenCalledWith(completeAdminRecovery, {
      params: {},
      body: { client: "web", password: "", confirmPassword: "", code: "" },
    });
    const heading = await screen.findByRole("heading", { name: "Save your recovery codes" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByRole("list", { name: "Recovery codes" })).toHaveTextContent("aaaaa-bbbbb");
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });

  it("copies the setup key", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<AdminRecoveryForm {...PROPS} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy key" }));
    expect(writeText).toHaveBeenCalledWith(PROPS.secret);
  });

  it("copies the setup key through the fallback when the Clipboard API is unavailable", async () => {
    const { execCommand, restore } = stubPlainHttpClipboard();
    try {
      render(<AdminRecoveryForm {...PROPS} />);
      await userEvent.click(screen.getByRole("button", { name: "Copy key" }));
      expect(execCommand).toHaveBeenCalledWith("copy");
    } finally {
      restore();
    }
  });

  it("survives a refused clipboard", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    render(<AdminRecoveryForm {...PROPS} />);
    await userEvent.click(screen.getByRole("button", { name: "Copy key" }));
    expect(screen.getByRole("button", { name: "Recover account" })).toBeVisible();
  });
});
