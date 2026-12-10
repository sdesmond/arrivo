import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DEFAULT_PASSWORD_POLICY, type PasswordPolicy } from "@/data/types";

const { api } = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api,
}));

import { ApiClientError } from "@/lib/api/client";
import { AccountSetupDialog } from "./account-setup-dialog";

const onUnavailable = vi.fn();
const onConflict = vi.fn();
const onFinished = vi.fn();

function renderDialog(policy: PasswordPolicy = DEFAULT_PASSWORD_POLICY) {
  return render(
    <AccountSetupDialog
      username="pending-person"
      policy={policy}
      onUnavailable={onUnavailable}
      onConflict={onConflict}
      onFinished={onFinished}
    />
  );
}

const refusal = (field: string, message: string, policy?: PasswordPolicy) =>
  new ApiClientError(422, "validation_failed", message, { [field]: [message] }, undefined, undefined, policy);

beforeEach(() => {
  vi.clearAllMocks();
  api.mockResolvedValue({ signedIn: true });
});

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Name"), "Alex");
  await user.type(screen.getByLabelText("Password"), "long-enough");
  await user.type(screen.getByLabelText("Confirm password"), "long-enough");
  await user.click(screen.getByRole("button", { name: "Save and continue" }));
}

describe("AccountSetupDialog", () => {
  it("shows prominent Arrivo branding", () => {
    renderDialog();
    expect(screen.getByRole("img", { name: "Arrivo" })).toHaveAttribute("height", "53");
    expect(document.querySelector('img[aria-hidden="true"]')).toHaveAttribute("height", "80");
  });

  it("shows the username as read-only text, not an input", () => {
    renderDialog();
    const dialog = screen.getByRole("dialog", { name: "Set up your account" });
    expect(dialog).toHaveTextContent("pending-person");
    expect(screen.queryByRole("textbox", { name: /username/i })).not.toBeInTheDocument();
  });

  it("offers Name, Password and Confirm password fields and a save button", () => {
    renderDialog();
    expect(screen.getByLabelText("Name")).toBeRequired();
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText("Confirm password")).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Save and continue" })).toBeInTheDocument();
  });

  it("offers no Close control", () => {
    renderDialog();
    expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
    expect(screen.queryByText("Close")).not.toBeInTheDocument();
  });

  it("ignores Escape and backdrop clicks", async () => {
    const user = userEvent.setup();
    renderDialog();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    const backdrop = document.querySelector('[data-slot="dialog-overlay"]');
    expect(backdrop).not.toBeNull();
    await user.click(backdrop as Element);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("submits the entered values through the API and hands the result on", async () => {
    const user = userEvent.setup();
    renderDialog();
    await fillAndSubmit(user);
    await waitFor(() => expect(onFinished).toHaveBeenCalledWith({ signedIn: true }));
    expect(api).toHaveBeenCalledWith(expect.objectContaining({ path: "/api/v1/account-setup/complete" }), {
      params: {},
      body: { client: "web", name: "Alex", password: "long-enough", confirmPassword: "long-enough" },
    });
  });

  it.each([
    [true, "/trips"],
    [false, "/sign-in"],
  ])("leaves for the right page by default when signedIn is %s", async (signedIn, destination) => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    api.mockResolvedValue({ signedIn });
    render(
      <AccountSetupDialog
        username="pending-person"
        policy={DEFAULT_PASSWORD_POLICY}
        onUnavailable={onUnavailable}
        onConflict={onConflict}
      />
    );
    await fillAndSubmit(user);
    await waitFor(() => expect(assign).toHaveBeenCalledWith(destination));
    vi.unstubAllGlobals();
  });

  it.each([
    ["name", "Name", "Name is required."],
    ["password", "Password", "Password must be 8 to 20 characters."],
    ["confirmPassword", "Confirm password", "Passwords do not match."],
  ] as const)("shows a %s error in an alert, focuses that field and keeps the name", async (field, label, error) => {
    const user = userEvent.setup();
    api.mockRejectedValue(refusal(field, error));
    renderDialog();
    await fillAndSubmit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(error);
    await waitFor(() => expect(screen.getByLabelText(label)).toHaveFocus());
    expect(screen.getByLabelText(label)).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText(label)).toHaveAccessibleDescription(expect.stringContaining(error));
    expect(screen.getByLabelText("Name")).toHaveValue("Alex");
    expect(screen.getByRole("button", { name: "Save and continue" })).toBeEnabled();
    expect(onFinished).not.toHaveBeenCalled();
  });

  it("puts a failure with no field, such as unreadable rules, on the password", async () => {
    const user = userEvent.setup();
    api.mockRejectedValue(new ApiClientError(503, "password_policy_unavailable", "Password rules are unavailable."));
    renderDialog();
    await fillAndSubmit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Password rules are unavailable.");
    await waitFor(() => expect(screen.getByLabelText("Password")).toHaveFocus());
  });

  it("words a transient failure generically", async () => {
    const user = userEvent.setup();
    api.mockRejectedValue(new ApiClientError(503, "server_error", "Something went wrong. Try again."));
    renderDialog();
    await fillAndSubmit(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
    api.mockRejectedValue(new Error("offline"));
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Try again."));
  });

  it("tells the page when the link is gone", async () => {
    const user = userEvent.setup();
    api.mockRejectedValue(new ApiClientError(404, "not_found", "This setup link can't be used."));
    renderDialog();
    await fillAndSubmit(user);
    await waitFor(() => expect(onUnavailable).toHaveBeenCalled());
    expect(onConflict).not.toHaveBeenCalled();
  });

  it("tells the page when another account is signed in", async () => {
    const user = userEvent.setup();
    api.mockRejectedValue(new ApiClientError(409, "conflict", "This setup link is for another account."));
    renderDialog();
    await fillAndSubmit(user);
    await waitFor(() => expect(onConflict).toHaveBeenCalled());
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  describe("password checklist", () => {
    const strict: PasswordPolicy = { ...DEFAULT_PASSWORD_POLICY, minNumbers: 1, minSpecial: 1 };

    it("lists the active requirements before typing and links them to the password field", () => {
      renderDialog(strict);
      const list = screen.getByRole("list");
      expect(list).toHaveTextContent("8 to 20 characters");
      expect(list).toHaveTextContent("At least 1 number");
      expect(list).toHaveTextContent("At least 1 special character");
      expect(list.querySelector("svg")).toBeNull();
      expect(screen.getByLabelText("Password")).toHaveAttribute("aria-describedby", expect.stringContaining(list.id));
    });

    it("checks each requirement live and removes the check when an edit breaks it", async () => {
      const user = userEvent.setup();
      renderDialog(strict);
      await user.type(screen.getByLabelText("Password"), "abcdefg1!");
      expect(screen.getByRole("list").querySelectorAll("svg")).toHaveLength(3);
      await user.type(screen.getByLabelText("Password"), "{Backspace}");
      expect(screen.getByRole("list").querySelectorAll("svg")).toHaveLength(2);
    });

    it("refreshes the checklist from the current rules a refused submission returns", async () => {
      const user = userEvent.setup();
      api.mockRejectedValue(
        refusal("password", "Password must be 12 to 20 characters.", { ...DEFAULT_PASSWORD_POLICY, minLength: 12 })
      );
      renderDialog();
      await fillAndSubmit(user);
      await waitFor(() => expect(screen.getByRole("list")).toHaveTextContent("12 to 20 characters"));
    });

    it("does not stop a submission the local checklist considers unmet, since the server decides", async () => {
      const user = userEvent.setup();
      renderDialog(strict);
      await fillAndSubmit(user);
      await waitFor(() => expect(api).toHaveBeenCalled());
    });

    it("sets no native length constraint on the password field", () => {
      renderDialog(strict);
      expect(screen.getByLabelText("Password")).not.toHaveAttribute("minlength");
      expect(screen.getByLabelText("Password")).not.toHaveAttribute("maxlength");
    });
  });

  it("keeps the button busy while saving and after success", async () => {
    const user = userEvent.setup();
    let release: () => void = () => {};
    api.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve({ signedIn: true });
      })
    );
    renderDialog();
    await fillAndSubmit(user);
    expect(await screen.findByRole("button", { name: "Save and continue" })).toBeDisabled();
    release();
    await waitFor(() => expect(onFinished).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Save and continue" })).toBeDisabled();
  });
});
