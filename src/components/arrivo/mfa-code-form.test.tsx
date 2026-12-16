import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

import { ApiClientError } from "@/lib/api/client";
import { completeMfaSession } from "@/lib/api/contract/auth";
import { MfaCodeForm } from "./mfa-code-form";

const REMEMBER_LABEL = "Don't ask for a code on this browser for 30 days";

afterEach(() => {
  api.mockReset();
});

function renderForm() {
  const props = { onSignedIn: vi.fn(), onBack: vi.fn() };
  const view = render(<MfaCodeForm {...props} />);
  return { ...view, ...props };
}

async function verify({ remember = false }: { remember?: boolean } = {}) {
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), "123456");
  if (remember) await user.click(screen.getByRole("checkbox", { name: REMEMBER_LABEL }));
  await user.click(screen.getByRole("button", { name: "Verify" }));
  return user;
}

describe("MfaCodeForm", () => {
  it("asks for an authenticator code with a labeled one-time-code input, focused on mount", () => {
    renderForm();
    const input = screen.getByLabelText("Authentication code");
    expect(input).toHaveAttribute("name", "code");
    expect(input).toHaveAttribute("inputmode", "numeric");
    expect(input).toHaveAttribute("autocomplete", "one-time-code");
    expect(input).toHaveFocus();
    expect(screen.getByRole("button", { name: "Verify" })).toBeInTheDocument();
  });

  it("posts, so a native submit never puts the code in the URL", () => {
    const { container } = renderForm();
    expect(container.querySelector("form")).toHaveAttribute("method", "post");
  });

  it("offers an unticked, labeled don't-ask-again box", () => {
    renderForm();
    const remember = screen.getByRole("checkbox", { name: REMEMBER_LABEL });
    expect(remember).not.toBeChecked();
    expect(remember).toHaveAttribute("name", "remember");
  });

  it("accepts a pasted code with a space without truncating it", async () => {
    renderForm();
    const input = screen.getByLabelText("Authentication code");
    await userEvent.setup().type(input, "123 456");
    expect(input).toHaveValue("123 456");
  });

  it("switches to a recovery code and back", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole("button", { name: "Use a recovery code" }));
    const recoveryInput = screen.getByLabelText("Recovery code");
    expect(recoveryInput).toHaveAttribute("inputmode", "text");
    expect(recoveryInput).toHaveFocus();
    expect(screen.getByText(/recovery codes you saved/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Use your authenticator app instead" }));
    expect(screen.getByLabelText("Authentication code")).toBeInTheDocument();
  });

  it.each([false, true])("posts the code with don't-ask-again %s, then reports the sign-in", async (remember) => {
    api.mockResolvedValue(null);
    const { onSignedIn } = renderForm();
    await verify({ remember });
    expect(api).toHaveBeenCalledExactlyOnceWith(completeMfaSession, {
      params: {},
      body: { client: "web", code: "123456", remember },
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    // Busy until the browser has left the page.
    expect(screen.getByRole("button", { name: "Verify" })).toHaveAttribute("aria-busy", "true");
  });

  it("is busy and cannot submit again while verifying", async () => {
    api.mockReturnValue(new Promise(() => {}));
    renderForm();
    const user = await verify();
    const button = screen.getByRole("button", { name: "Verify" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    await user.type(screen.getByRole("textbox"), "{Enter}");
    expect(api).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new ApiClientError(401, "invalid_code", "That code didn't work. Try again."), "That code didn't work."],
    [new ApiClientError(429, "locked_out", "Too many attempts. Try again in 15 minutes."), "Too many attempts."],
    [new ApiClientError(502, "server_error", "Could not save changes. Try again."), "Something went wrong. Try again."],
    [new Error("unexpected"), "Something went wrong. Try again."],
  ])("shows the failure in an alert linked to the input and resets the fields (%#)", async (failure, message) => {
    api.mockRejectedValue(failure);
    const { onSignedIn } = renderForm();
    await verify({ remember: true });
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    const input = screen.getByLabelText("Authentication code");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.getAttribute("aria-describedby")).toContain("mfa-error");
    expect(input).toHaveValue("");
    expect(screen.getByRole("checkbox", { name: REMEMBER_LABEL })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Verify" })).toBeEnabled();
    expect(onSignedIn).not.toHaveBeenCalled();
  });

  it("only offers the way back once the sign-in has expired", async () => {
    api.mockRejectedValue(
      new ApiClientError(401, "sign_in_expired", "Your sign-in timed out. Enter your username and password again.")
    );
    renderForm();
    await verify();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your sign-in timed out.");
    expect(screen.queryByLabelText("Authentication code")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Verify" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to sign in" })).toHaveFocus();
  });

  it("calls onBack from the back button", async () => {
    const { onBack } = renderForm();
    await userEvent.setup().click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(onBack).toHaveBeenCalledOnce();
  });
});
