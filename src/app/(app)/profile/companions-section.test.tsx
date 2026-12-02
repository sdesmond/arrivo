import { beforeEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { api, ApiClientError } from "@/lib/api/client";
import { addCompanion, updateCompanion } from "@/lib/api/contract/profile";
import { CompanionsSection } from "./companions-section";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api: vi.fn().mockResolvedValue(undefined),
}));

beforeEach(() => vi.clearAllMocks());

it.each([500, 409])("retains a failed draft after %i and retries with its original ID", async (status) => {
  const user = userEvent.setup();
  vi.mocked(api).mockRejectedValueOnce(
    new ApiClientError(status, status === 409 ? "conflict" : "server_error", "Could not add companion.")
  );
  render(<CompanionsSection companions={[]} />);
  const input = screen.getByRole("textbox", { name: "Companion name" });
  await user.type(input, " Jordan ");
  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not add companion."));
  expect(input).toHaveValue(" Jordan ");
  await user.type(input, "{Enter}");
  await waitFor(() => expect(input).toHaveValue(""));
  expect(api).toHaveBeenCalledTimes(2);
  const [first, second] = vi.mocked(api).mock.calls;
  expect(first).toEqual([
    addCompanion,
    {
      params: {},
      body: { id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: "Jordan" },
    },
  ]);
  expect(second).toEqual(first);
});

it("uses a new ID for a changed draft after a failure", async () => {
  const user = userEvent.setup();
  vi.mocked(api).mockRejectedValueOnce(new ApiClientError(422, "validation_failed", "Could not add companion."));
  render(<CompanionsSection companions={[]} />);
  const input = screen.getByRole("textbox", { name: "Companion name" });
  await user.type(input, "Jordan{Enter}");
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  await user.type(input, " Travel{Enter}");
  await waitFor(() => expect(input).toHaveValue(""));
  const [first, second] = vi.mocked(api).mock.calls.map((call) => (call[1] as { body: { id: string } }).body.id);
  expect(first).not.toBe(second);
});

it("clears age while omitting the companion's other fields", async () => {
  const user = userEvent.setup();
  const id = "123e4567-e89b-12d3-a456-426614174000";
  render(
    <CompanionsSection companions={[{ id, name: "Alex", age: 30, passportNationality: "Canadian", position: 0 }]} />
  );
  await user.click(screen.getByRole("button", { name: "Edit Alex" }));
  await user.clear(screen.getByRole("spinbutton", { name: "Age" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(updateCompanion, {
      params: { id },
      body: { age: null },
    })
  );
});
