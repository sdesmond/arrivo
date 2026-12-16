import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/components/arrivo/account-setup-flow", () => ({ AccountSetupFlow: () => <div>setup flow</div> }));
import AccountSetupPage from "./page";

describe("AccountSetupPage", () => {
  it("renders the client flow, reading no cookie itself", () => {
    render(<AccountSetupPage />);
    expect(screen.getByText("setup flow")).toBeInTheDocument();
  });
});
