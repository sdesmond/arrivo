import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/link", () => ({
  default: ({ children, href, className }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", setTheme: vi.fn() }),
}));

vi.mock("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({
    children,
    onClick,
    title,
    className,
    style,
  }: {
    children: React.ReactNode;
    onClick?: React.MouseEventHandler;
    title?: string;
    className?: string;
    style?: React.CSSProperties;
  }) => (
    <button onClick={onClick} title={title} className={className} style={style}>
      {children}
    </button>
  ),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({
    children,
    onClick,
    variant,
  }: {
    children: React.ReactNode;
    onClick?: React.MouseEventHandler;
    variant?: "default" | "destructive";
  }) => (
    <button data-variant={variant} onClick={onClick}>
      {children}
    </button>
  ),
}));

import { MobilePastTab } from "./mobile-past-tab";
import { CollaboratorRole, type Trip } from "@/data/types";

const pastTrips: Trip[] = [
  {
    version: 1,
    id: "trip-1",
    name: "Lisbon Escape",
    status: "past",
    startDate: "2025-09-01",
    endDate: "2025-09-07",
    accessRole: CollaboratorRole.Manager,
  },
  {
    version: 1,
    id: "trip-2",
    name: "NYC Visit",
    status: "past",
    startDate: "2025-11-01",
    endDate: "2025-11-05",
    accessRole: CollaboratorRole.Manager,
  },
];

describe("MobilePastTab", () => {
  it("renders past trip names", () => {
    render(<MobilePastTab trips={pastTrips} dateFormat="MM/DD/YYYY" />);
    expect(screen.getByText("Lisbon Escape")).toBeInTheDocument();
    expect(screen.getByText("NYC Visit")).toBeInTheDocument();
  });

  it("renders a delete option with destructive styling", () => {
    render(<MobilePastTab trips={[pastTrips[0]]} dateFormat="MM/DD/YYYY" onDeleteTrip={vi.fn()} />);
    expect(screen.getByRole("button", { name: /delete trip/i })).toHaveAttribute("data-variant", "destructive");
  });

  it("calls the edit and delete callbacks for the selected trip", async () => {
    const user = userEvent.setup();
    const onEditTrip = vi.fn();
    const onDeleteTrip = vi.fn();

    render(
      <MobilePastTab
        trips={[pastTrips[0]]}
        dateFormat="MM/DD/YYYY"
        onEditTrip={onEditTrip}
        onDeleteTrip={onDeleteTrip}
      />
    );

    await user.click(screen.getByRole("button", { name: /edit trip/i }));
    await user.click(screen.getByRole("button", { name: /delete trip/i }));

    expect(onEditTrip).toHaveBeenCalledWith(pastTrips[0]);
    expect(onDeleteTrip).toHaveBeenCalledWith(pastTrips[0]);
  });

  it("does not show edit button when onEditTrip is not provided", () => {
    render(<MobilePastTab trips={[pastTrips[0]]} dateFormat="MM/DD/YYYY" onDeleteTrip={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /edit trip/i })).not.toBeInTheDocument();
  });

  it("shows delete button when only onDeleteTrip is provided", () => {
    render(<MobilePastTab trips={[pastTrips[0]]} dateFormat="MM/DD/YYYY" onDeleteTrip={vi.fn()} />);
    expect(screen.getByRole("button", { name: /delete trip/i })).toBeInTheDocument();
  });

  it.each([CollaboratorRole.Editor, CollaboratorRole.Viewer])(
    "hides delete button for a %s even when onDeleteTrip is provided",
    (accessRole) => {
      const trip: Trip = { ...pastTrips[0], accessRole };
      render(<MobilePastTab trips={[trip]} dateFormat="MM/DD/YYYY" onDeleteTrip={vi.fn()} />);
      expect(screen.queryByRole("button", { name: /delete trip/i })).not.toBeInTheDocument();
    }
  );

  it("hides the trip options trigger for a non-manager when only onDeleteTrip is provided", () => {
    const trip: Trip = { ...pastTrips[0], accessRole: CollaboratorRole.Editor };
    render(<MobilePastTab trips={[trip]} dateFormat="MM/DD/YYYY" onDeleteTrip={vi.fn()} />);
    expect(screen.queryByTitle("Trip options")).not.toBeInTheDocument();
  });

  it("hides edit button for a viewer even when onEditTrip is provided", () => {
    const trip: Trip = { ...pastTrips[0], accessRole: CollaboratorRole.Viewer };
    render(<MobilePastTab trips={[trip]} dateFormat="MM/DD/YYYY" onEditTrip={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /edit trip/i })).not.toBeInTheDocument();
  });

  it("hides the trip options trigger for a viewer when only onEditTrip is provided", () => {
    const trip: Trip = { ...pastTrips[0], accessRole: CollaboratorRole.Viewer };
    render(<MobilePastTab trips={[trip]} dateFormat="MM/DD/YYYY" onEditTrip={vi.fn()} />);
    expect(screen.queryByTitle("Trip options")).not.toBeInTheDocument();
  });

  it("shows edit button for an editor", () => {
    const trip: Trip = { ...pastTrips[0], accessRole: CollaboratorRole.Editor };
    render(<MobilePastTab trips={[trip]} dateFormat="MM/DD/YYYY" onEditTrip={vi.fn()} />);
    expect(screen.getByRole("button", { name: /edit trip/i })).toBeInTheDocument();
  });

  it("renders without the dropdown menu when no handlers provided", () => {
    render(<MobilePastTab trips={[pastTrips[0]]} dateFormat="MM/DD/YYYY" />);
    expect(screen.queryByTitle("Trip options")).not.toBeInTheDocument();
  });

  it("renders start date with day count", () => {
    render(<MobilePastTab trips={[pastTrips[0]]} dateFormat="MM/DD/YYYY" />);
    expect(screen.getByText(/Sep 1/)).toBeInTheDocument();
    expect(screen.getByText(/7 days/)).toBeInTheDocument();
  });

  it('renders "No dates" when startDate is missing', () => {
    const tripNoDates: Trip = { version: 1, id: "trip-3", name: "Mystery Trip", status: "past" };
    render(<MobilePastTab trips={[tripNoDates]} dateFormat="MM/DD/YYYY" />);
    expect(screen.getByText(/No dates/)).toBeInTheDocument();
  });

  it("renders dayTotal for dateless trips", () => {
    const tripNoDates: Trip = { version: 1, id: "trip-3", name: "Mystery Trip", status: "past", dayTotal: 3 };
    render(<MobilePastTab trips={[tripNoDates]} dateFormat="MM/DD/YYYY" />);
    expect(screen.getByText(/3 days/)).toBeInTheDocument();
  });

  it("clicking the trip options trigger exercises preventDefault handler", async () => {
    const user = userEvent.setup();
    render(<MobilePastTab trips={[pastTrips[0]]} dateFormat="MM/DD/YYYY" onEditTrip={vi.fn()} />);
    const trigger = screen.getByTitle("Trip options");
    await user.click(trigger);
    expect(trigger).toBeInTheDocument();
  });
});
