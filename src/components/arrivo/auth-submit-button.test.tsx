import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const formStatus = vi.hoisted(() => ({ pending: false }));

vi.mock("react-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-dom")>()),
  useFormStatus: () => formStatus,
}));

import { AuthSubmitButton } from "./auth-submit-button";

describe("AuthSubmitButton", () => {
  it("shows its label while idle", () => {
    formStatus.pending = false;
    render(<AuthSubmitButton label="Verify" />);
    const button = screen.getByRole("button", { name: "Verify" });
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute("type", "submit");
  });

  it("can be told it is busy by a form that submits through its own handler", () => {
    formStatus.pending = false;
    render(<AuthSubmitButton label="Sign in" pending />);
    expect(screen.getByRole("button", { name: "Sign in" })).toHaveAttribute("aria-busy", "true");
  });

  it("can be disabled without looking busy", () => {
    formStatus.pending = false;
    render(<AuthSubmitButton label="Sign in" disabled />);
    const button = screen.getByRole("button", { name: "Sign in" });
    expect(button).toBeDisabled();
    expect(button).not.toHaveAttribute("aria-busy");
  });

  it("keeps its label, disables itself, and shows it is busy while the form submits", () => {
    formStatus.pending = true;
    render(<AuthSubmitButton label="Verify" />);
    const button = screen.getByRole("button", { name: "Verify" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
  });
});
