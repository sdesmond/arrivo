import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const mockState = vi.hoisted(() => ({
  value: undefined as { error?: string; mfaRequired?: boolean; policy?: PasswordPolicy } | undefined,
}));
const { api } = vi.hoisted(() => ({ api: vi.fn() }));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: (_action: unknown, init: unknown) => [mockState.value ?? init, _action, false],
  };
});

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

import { renderToString } from "react-dom/server";
import { SignInForm, AdminSetupForm } from "./auth-forms";
import { completeMfaSession, createSession } from "@/lib/api/contract/auth";
import { ApiClientError } from "@/lib/api/client";
import { DEFAULT_PASSWORD_POLICY, SignInNotice, type PasswordPolicy } from "@/data/types";
import { USERNAME_MAX_LENGTH } from "@/lib/username";
import { SIGN_IN_PASSWORD_MAX_LENGTH } from "@/lib/validation-limits";

const noopAction = vi.fn(async () => undefined);

afterEach(() => {
  mockState.value = undefined;
  api.mockReset();
});

async function submit({ keep = false }: { keep?: boolean } = {}) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Username"), "alice");
  await user.type(screen.getByLabelText("Password"), "secret-pass");
  if (keep) await user.click(screen.getByRole("checkbox", { name: "Keep me signed in" }));
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  return user;
}

describe("SignInForm", () => {
  it("renders username and password fields", () => {
    render(<SignInForm />);
    const username = screen.getByLabelText("Username");
    expect(username).toHaveAttribute("name", "username");
    expect(username).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("caps the username at the limit the server enforces", () => {
    render(<SignInForm />);
    expect(screen.getByLabelText("Username")).toHaveAttribute("maxlength", String(USERNAME_MAX_LENGTH));
  });

  it("caps the password at the server's limit in characters, with no native maxLength to miscount emoji", async () => {
    const user = userEvent.setup();
    render(<SignInForm />);
    const password = screen.getByLabelText("Password");
    expect(password).not.toHaveAttribute("maxlength");

    await user.type(password, "p".repeat(SIGN_IN_PASSWORD_MAX_LENGTH + 5));
    expect(password).toHaveValue("p".repeat(SIGN_IN_PASSWORD_MAX_LENGTH));

    await user.clear(password);
    await user.click(password);
    await user.paste("😀".repeat(SIGN_IN_PASSWORD_MAX_LENGTH + 2));
    expect(password).toHaveValue("😀".repeat(SIGN_IN_PASSWORD_MAX_LENGTH));
  });

  it("posts, so a submit before the page is interactive never puts the password in the URL", () => {
    const { container } = render(<SignInForm />);
    expect(container.querySelector("form")).toHaveAttribute("method", "post");
  });

  it("cannot be submitted until it is interactive", () => {
    const markup = new DOMParser().parseFromString(renderToString(<SignInForm />), "text/html");
    expect(markup.querySelector('button[type="submit"]')?.hasAttribute("disabled")).toBe(true);
    render(<SignInForm />);
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it.each([false, true])("posts the credentials with Keep me signed in %s, then leaves for trips", async (keep) => {
    api.mockResolvedValue({ mfaRequired: false });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);
    await submit({ keep });
    expect(api).toHaveBeenCalledExactlyOnceWith(createSession, {
      params: {},
      body: { client: "web", username: "alice", password: "secret-pass", keepSignedIn: keep },
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
    // Busy until the browser has left the page.
    expect(screen.getByRole("button", { name: "Sign in" })).toHaveAttribute("aria-busy", "true");
  });

  it("is busy and cannot submit again while signing in", async () => {
    api.mockReturnValue(new Promise(() => {}));
    render(<SignInForm />);
    const user = await submit();
    const button = screen.getByRole("button", { name: "Sign in" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    await user.type(screen.getByLabelText("Password"), "{Enter}");
    expect(api).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new ApiClientError(401, "invalid_credentials", "Invalid username or password."), "Invalid username or password."],
    [
      new ApiClientError(429, "locked_out", "Too many attempts. Try again in 10 minutes."),
      "Too many attempts. Try again in 10 minutes.",
    ],
    [new ApiClientError(0, "network_error", "Could not reach the server. Try again."), "Could not reach the server."],
    [new ApiClientError(502, "server_error", "Could not save changes. Try again."), "Something went wrong. Try again."],
    [new Error("unexpected"), "Something went wrong. Try again."],
  ])("shows the failure, marks the fields and resets the form (%#)", async (failure, message) => {
    api.mockRejectedValue(failure);
    render(<SignInForm />);
    await submit({ keep: true });
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    for (const label of ["Username", "Password"]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription(expect.stringContaining(message));
      expect(screen.getByLabelText(label)).toHaveValue("");
    }
    expect(screen.getByRole("checkbox", { name: "Keep me signed in" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();
  });

  it("renders submit button", () => {
    render(<SignInForm />);
    expect(screen.getByRole("button", { name: /sign in/i })).toBeInTheDocument();
  });
});

describe("SignInForm — security flows", () => {
  it("offers an unticked Keep me signed in box that explains the shorter session", () => {
    render(<SignInForm />);
    const keep = screen.getByRole("checkbox", { name: "Keep me signed in" });
    expect(keep).not.toBeChecked();
    expect(keep).toHaveAttribute("name", "keepSignedIn");
    expect(keep).toHaveAccessibleDescription("Otherwise you're signed out after 12 hours.");
  });

  it("switches to the code step when the password step asks for a second factor, and back again", async () => {
    api.mockResolvedValue({ mfaRequired: true });
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} notice={SignInNotice.PasswordChanged} />);
    const user = await submit();
    expect(await screen.findByLabelText("Authentication code")).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(onSignedIn).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("leaves for trips once the code step succeeds", async () => {
    api.mockResolvedValueOnce({ mfaRequired: true }).mockResolvedValueOnce(null);
    const onSignedIn = vi.fn();
    render(<SignInForm onSignedIn={onSignedIn} />);
    const user = await submit();
    await user.type(await screen.findByLabelText("Authentication code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify" }));
    expect(api).toHaveBeenLastCalledWith(completeMfaSession, {
      params: {},
      body: { client: "web", code: "123456", remember: false },
    });
    expect(onSignedIn).toHaveBeenCalledTimes(1);
  });

  it("explains why the user was sent back to sign in", () => {
    render(<SignInForm notice={SignInNotice.PasswordChanged} />);
    expect(screen.getByRole("status")).toHaveTextContent("Password changed. Sign in with your new password.");
  });

  it.each([
    [SignInNotice.MfaEnabled, "Two-factor authentication is on."],
    [SignInNotice.MfaDisabled, "Two-factor authentication is off."],
    [SignInNotice.SignedOutEverywhere, "Signed out on all devices."],
  ])("shows the %s notice", (notice, text) => {
    render(<SignInForm notice={notice} />);
    expect(screen.getByRole("status")).toHaveTextContent(text);
  });

  it("ignores unknown notices", () => {
    render(<SignInForm notice="<script>" />);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});

describe("AdminSetupForm", () => {
  it("focuses username when setup opens instead of the page heading", () => {
    render(
      <>
        <h1 tabIndex={-1}>Welcome to Arrivo!</h1>
        <AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />
      </>
    );
    expect(screen.getByLabelText("Username")).toHaveFocus();
  });

  it("renders name, username and password fields", () => {
    render(<AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />);
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    const username = screen.getByLabelText("Username");
    expect(username).toHaveAttribute("name", "username");
    expect(username).toHaveAttribute("minlength", "3");
    expect(username).toHaveAttribute("maxlength", "30");
    // Native constraints count UTF-16 units; the live rules count code points, so the browser must not enforce them.
    expect(screen.getByLabelText("Password")).not.toHaveAttribute("minlength");
    expect(screen.getByLabelText("Password")).not.toHaveAttribute("maxlength");
  });

  it("renders submit button", () => {
    render(<AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />);
    expect(screen.getByRole("button", { name: /create admin account/i })).toBeInTheDocument();
  });

  it("shows error alert when state has error", () => {
    mockState.value = { error: "That username is taken." };
    render(<AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("That username is taken.")).toBeInTheDocument();
  });

  it("sets aria-invalid on inputs when there is an error", () => {
    mockState.value = { error: "Signup failed" };
    render(<AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />);
    expect(screen.getByLabelText("Username")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("admin setup contract", () => {
  it("renders required fields in order with password-manager support", () => {
    const { container } = render(<AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />);
    expect(Array.from(container.querySelectorAll("input")).map((input) => input.name)).toEqual([
      "username",
      "name",
      "password",
      "confirmPassword",
    ]);
    for (const label of ["Username", "Name", "Password", "Confirm password"]) {
      expect(screen.getByLabelText(label)).toBeRequired();
    }
    expect(screen.getByLabelText("Name")).toHaveAttribute("autocomplete", "name");
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("Confirm password")).toHaveAttribute("autocomplete", "new-password");
  });
  it("associates every setup field with errors", () => {
    mockState.value = { error: "Setup is already complete. Sign in to continue." };
    render(<AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />);
    for (const label of ["Username", "Name", "Password", "Confirm password"]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription(
        expect.stringContaining("Setup is already complete. Sign in to continue.")
      );
    }
  });
});

describe("AdminSetupForm password checklist", () => {
  const strict: PasswordPolicy = { ...DEFAULT_PASSWORD_POLICY, minUppercase: 1, minNumbers: 1 };

  it("shows the active requirements before typing, linked to the password field", () => {
    render(<AdminSetupForm action={noopAction} policy={strict} />);
    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(list.querySelector("svg")).toBeNull();
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-describedby", expect.stringContaining(list.id));
    expect(screen.getByLabelText("Confirm password")).not.toHaveAttribute(
      "aria-describedby",
      expect.stringContaining(list.id)
    );
  });

  it("checks and unchecks requirements as the password is edited, with no failure mark", async () => {
    const user = userEvent.setup();
    const { container } = render(<AdminSetupForm action={noopAction} policy={strict} />);
    const field = screen.getByLabelText("Password");
    await user.type(field, "Abcdefg1");
    expect(screen.getByRole("list").querySelectorAll("svg")).toHaveLength(3);
    await user.type(field, "{Backspace}");
    expect(screen.getByRole("list").querySelectorAll("svg")).toHaveLength(1);
    expect(container.querySelector(".lucide-x, .lucide-circle-x")).toBeNull();
  });

  it("refreshes the checklist from the rules a failed submission returns", () => {
    mockState.value = {
      error: "Password must be 8 to 20 characters.",
      policy: { ...DEFAULT_PASSWORD_POLICY, minLength: 12 },
    };
    render(<AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />);
    expect(screen.getByRole("list")).toHaveTextContent("12 to 20 characters");
  });

  it("omits disabled classes", () => {
    render(<AdminSetupForm action={noopAction} policy={DEFAULT_PASSWORD_POLICY} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
});
