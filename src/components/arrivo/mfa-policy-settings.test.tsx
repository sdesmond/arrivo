import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
const save = vi.hoisted(() => vi.fn());
const apiCalls = vi.hoisted(() => vi.fn());
// `save` stands in for the server's answer in the control's statuses; the shim turns it into the API's wire shape.
vi.mock("@/lib/api/client", async (original) => {
  const actual = await original<typeof import("@/lib/api/client")>();
  const refuse = (status: number, code: string, stale?: true) =>
    new actual.ApiClientError(status, code, code, undefined, undefined, undefined, undefined, stale);
  return {
    ...actual,
    api: async (endpoint: unknown, input: { body: { required: boolean; expected: boolean } }) => {
      apiCalls(endpoint, input);
      const result = await save(input.body.required, input.body.expected);
      if (result.status === "ok") return { required: result.required };
      if (result.status === "stale") throw refuse(409, "conflict", true);
      if (result.status === "forbidden") throw refuse(403, "forbidden");
      if (result.status === "signed-out") throw refuse(401, "unauthenticated");
      if (result.status === "enrollment") throw refuse(403, "mfa_enrollment_required");
      // The real origin refusal shares the admin refusal's code (docs/api-v1.md); "other-403" is a code not sent today.
      if (result.status === "csrf") throw refuse(403, "forbidden");
      if (result.status === "other-403") throw refuse(403, "future_refusal");
      if (result.status === "invalid") throw refuse(422, "validation_failed");
      if (result.status === "not-found") throw refuse(404, "not_found");
      if (result.status === "app-unavailable") throw refuse(503, "app_unavailable");
      if (result.status === "key-unavailable") throw refuse(503, "key_unavailable");
      throw refuse(503, "mfa_policy_unavailable");
    },
  };
});
import { saveMfaPolicy } from "@/lib/api/contract/admin";
const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
import { MfaPolicySettings, MfaRequirementControl } from "./mfa-policy-settings";
describe("MfaPolicySettings", () => {
  beforeEach(() => {
    save.mockReset();
    router.push.mockClear();
  });
  it("saves expected value and shows no save status", async () => {
    save.mockResolvedValue({ status: "ok", required: true });
    render(<MfaPolicySettings required={false} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(apiCalls).toHaveBeenCalledWith(saveMfaPolicy, { params: {}, body: { required: true, expected: false } });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
  it.each([
    ["signed-out", "/sign-in"],
    ["enrollment", "/mfa-enrollment"],
  ])("sends a %s save to %s", async (status, path) => {
    save.mockResolvedValue({ status });
    render(<MfaPolicySettings required={false} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(router.push).toHaveBeenCalledWith(path);
    expect(screen.getByRole("switch")).not.toBeChecked();
    // The page is already on its way out, so an error would only flash until navigation finishes.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("calls the real origin refusal a change of admin access, since it shares the forbidden code", async () => {
    save.mockResolvedValue({ status: "csrf" });
    render(<MfaPolicySettings required={false} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(screen.getByRole("alert")).toHaveTextContent(/admin access changed/i);
  });
  it("does not call a 403 with another code a change of admin access", async () => {
    save.mockResolvedValue({ status: "other-403" });
    render(<MfaPolicySettings required={false} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(screen.getByRole("alert")).not.toHaveTextContent(/admin access changed/i);
    expect(router.push).not.toHaveBeenCalled();
  });
  it.each([
    ["forbidden", "admin access changed"],
    ["invalid", "Invalid policy change"],
    ["key-unavailable", "DATA_ENCRYPTION_KEY"],
    ["unavailable", "unavailable"],
    ["not-found", "no longer exists"],
    ["app-unavailable", "isn't set up"],
  ])("explains a %s refusal and keeps the saved value", async (status, text) => {
    save.mockResolvedValue({ status });
    render(<MfaPolicySettings required={false} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(screen.getByRole("switch")).not.toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent(new RegExp(text, "i"));
  });
  it("preserves value and explains refused saves", async () => {
    save.mockResolvedValue({ status: "stale" });
    render(<MfaPolicySettings required={false} />);
    await userEvent.click(screen.getByRole("switch"));
    expect(screen.getByRole("switch")).not.toBeChecked();
    expect(screen.getByRole("alert")).toBeVisible();
  });
});

it("disables unavailable policy instead of presenting an editable default", () => {
  render(<MfaPolicySettings />);
  expect(screen.getByRole("switch")).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("alert")).toHaveTextContent("unavailable");
});
it("reports rejected transport failures without changing saved value", async () => {
  save.mockRejectedValue(new Error("transport"));
  render(<MfaPolicySettings required={true} />);
  await userEvent.click(screen.getByRole("switch"));
  expect(screen.getByRole("switch")).toBeChecked();
  expect(screen.getByRole("alert")).toHaveTextContent("unavailable");
});

it("explains the effect of each saved switch state", async () => {
  save.mockResolvedValue({ status: "ok", required: true });
  render(<MfaPolicySettings required={false} />);
  expect(screen.getByText("Turning this on will enforce 2FA enrollment at next sign-in")).toBeVisible();
  await userEvent.click(screen.getByRole("switch"));
  expect(screen.getByText("Turning this off will not remove 2FA from users currently enrolled")).toBeVisible();
});

it("resets mounted switch to refreshed authoritative value", () => {
  const { rerender } = render(<MfaPolicySettings required={false} />);
  rerender(<MfaPolicySettings required={true} />);
  expect(screen.getByRole("switch")).toBeChecked();
  expect(screen.getByText("Turning this off will not remove 2FA from users currently enrolled")).toBeVisible();
  rerender(<MfaPolicySettings required={false} />);
  expect(screen.getByRole("switch")).not.toBeChecked();
});
it.each(["resolve", "reject"])("disables duplicate gestures while deferred save will %s", async (outcome) => {
  save.mockReset();
  let resolveSave!: (value: { status: "ok"; required: boolean }) => void;
  let rejectSave!: (error: Error) => void;
  save.mockReturnValue(
    new Promise((resolve, reject) => {
      resolveSave = resolve;
      rejectSave = reject;
    })
  );
  render(<MfaPolicySettings required={false} />);
  const control = screen.getByRole("switch");
  await userEvent.click(control);
  expect(control).toHaveAttribute("aria-disabled", "true");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  await userEvent.click(control);
  await userEvent.keyboard(" ");
  expect(save).toHaveBeenCalledTimes(1);
  await act(async () => {
    if (outcome === "resolve") resolveSave({ status: "ok", required: true });
    else rejectSave(new Error("transport"));
  });
  expect(control).not.toHaveAttribute("aria-disabled", "true");
  expect(control).toHaveAttribute("aria-checked", outcome === "resolve" ? "true" : "false");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  if (outcome === "reject") expect(screen.getByRole("alert")).toBeVisible();
});

it("shows inherited policy as on and disabled without changing its individual value", () => {
  render(<MfaRequirementControl label="Require 2FA" required={false} inherited onSave={save} />);
  expect(screen.getByRole("switch")).toBeChecked();
  expect(screen.getByRole("switch")).toHaveAttribute("aria-disabled", "true");
});
