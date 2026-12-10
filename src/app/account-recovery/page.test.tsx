// @vitest-environment node
import { expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import AdminRecoveryPage from "./page";

vi.mock("./page-client", () => ({ AdminRecoveryPageClient: () => "Checking recovery status" }));

it("hands the CLI token to the exchange route", async () => {
  await AdminRecoveryPage({ searchParams: Promise.resolve({ token: "a+b" }) });
  expect(redirect).toHaveBeenCalledWith("/account-recovery/open?token=a%2Bb");
});

it("renders the client status view without a token prop", async () => {
  const page = await AdminRecoveryPage({ searchParams: Promise.resolve({}) });
  expect(renderToStaticMarkup(page)).toBe("Checking recovery status");
});
