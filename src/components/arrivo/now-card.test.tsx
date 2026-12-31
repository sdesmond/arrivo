import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { GeoHintStatus, RouteResult } from "@/data/types";

const { mockUseRouteForEvent, mockRouterPush } = vi.hoisted(() => ({
  mockUseRouteForEvent: vi.fn<() => { routeResult: RouteResult | null; geolocationStatus: GeoHintStatus | null }>(
    () => ({
      routeResult: { status: "loading" },
      geolocationStatus: null,
    })
  ),
  mockRouterPush: vi.fn(),
}));

vi.mock("./use-route-for-event", () => ({
  useRouteForEvent: mockUseRouteForEvent,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockRouterPush }),
}));

vi.mock("lucide-react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("lucide-react")>();
  return {
    ...actual,
    Hotel: ({ strokeWidth, ...props }: React.SVGProps<SVGSVGElement> & { strokeWidth?: number }) => (
      <svg data-testid="hotel-icon" data-stroke-width={strokeWidth} {...props} />
    ),
  };
});

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    className,
    style,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
    style?: React.CSSProperties;
  }) => (
    <a href={href} className={className} style={style}>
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
  }: {
    children: React.ReactNode;
    onClick?: React.MouseEventHandler;
    title?: string;
    className?: string;
  }) => (
    <button onClick={onClick} title={title} className={className}>
      {children}
    </button>
  ),
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick }: { children: React.ReactNode; onClick?: React.MouseEventHandler }) => (
    <button onClick={onClick}>{children}</button>
  ),
}));

import { NowCard } from "./now-card";
import { MockDateProvider } from "@/components/providers/mock-date-provider";
import { formatAnchorDateTime } from "./reservation-type-badge";
import { CollaboratorRole, type Trip, type TripEvent } from "@/data/types";

const NOW_ISO = "2026-05-13T12:00:00.000Z";

const linkedEventNow: TripEvent = {
  version: 1,
  id: "linked-1",
  tripId: "trip-1",
  name: "Check-in — Hotel Avenida Palace",
  startAt: "2026-05-13T11:00:00Z",
  endAt: "2026-05-13T12:30:00Z",
  position: new Date("2026-05-13T11:00:00Z").getTime(),
  linkedReservationId: "res-1",
  reservationType: "lodging",
};

const linkedEventNextUp: TripEvent = {
  version: 1,
  id: "linked-2",
  tripId: "trip-1",
  name: "Check-in — Hotel Avenida Palace",
  startAt: "2026-05-13T14:00:00Z",
  position: new Date("2026-05-13T14:00:00Z").getTime(),
  linkedReservationId: "res-1",
  reservationType: "lodging",
};

function Wrapper({ children }: { children: React.ReactNode }) {
  return <MockDateProvider initialISO={NOW_ISO}>{children}</MockDateProvider>;
}

const activeTrip: Trip = {
  version: 1,
  id: "trip-1",
  name: "Tokyo Adventure",
  status: "active",
  startDate: "2026-05-10",
  endDate: "2026-05-20",
};

const todayEvents: TripEvent[] = [
  {
    version: 1,
    id: "ev-1",
    name: "Museum Visit",
    startAt: "2026-05-13T10:00:00Z",
    endAt: "2026-05-13T12:30:00Z",
    position: 0,
  },
  { version: 1, id: "ev-2", name: "Dinner", startAt: "2026-05-13T19:00:00Z", position: 1 },
];

const upcomingTrip: Trip = {
  version: 1,
  id: "trip-2",
  name: "Paris Trip",
  status: "upcoming",
  startDate: "2026-06-01",
  endDate: "2026-06-10",
};

describe("NowCard", () => {
  const originalTz = process.env.TZ;

  beforeEach(() => {
    process.env.TZ = "UTC";
    mockUseRouteForEvent.mockReset();
    mockUseRouteForEvent.mockReturnValue({ routeResult: { status: "loading" }, geolocationStatus: null });
    mockRouterPush.mockReset();
  });

  afterEach(() => {
    process.env.TZ = originalTz;
  });

  it("renders trip name for active trip", () => {
    render(<NowCard trip={activeTrip} todayEvents={todayEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getAllByText("Tokyo Adventure").length).toBeGreaterThanOrEqual(1);
  });

  it("renders dates in MM/DD/YYYY format", () => {
    render(<NowCard trip={activeTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByText(/May 10, 2026/)).toBeInTheDocument();
    expect(screen.getByText(/May 20, 2026/)).toBeInTheDocument();
  });

  it("renders dates in DD/MM/YYYY format", () => {
    render(<NowCard trip={activeTrip} todayEvents={[]} dateFormat="DD/MM/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByText(/10 May 2026/)).toBeInTheDocument();
    expect(screen.getByText(/20 May 2026/)).toBeInTheDocument();
  });

  it("renders upcoming trip without crash", () => {
    render(<NowCard trip={upcomingTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getAllByText("Paris Trip").length).toBeGreaterThanOrEqual(1);
  });

  it("renders trip options trigger", () => {
    render(<NowCard trip={activeTrip} todayEvents={[]} onEditTrip={vi.fn()} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    expect(screen.getByRole("button", { name: /trip options/i })).toBeInTheDocument();
  });

  it("calls onEditTrip when edit trip is clicked in the dropdown", async () => {
    const user = userEvent.setup();
    const onEditTrip = vi.fn();
    render(<NowCard trip={activeTrip} todayEvents={[]} onEditTrip={onEditTrip} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    await user.click(screen.getByRole("button", { name: /edit trip/i }));
    expect(onEditTrip).toHaveBeenCalledWith(activeTrip);
  });

  it("does not render edit trip item when onEditTrip is absent", () => {
    render(<NowCard trip={activeTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.queryByRole("button", { name: /edit trip/i })).not.toBeInTheDocument();
  });

  it("shows Delete trip when onDeleteTrip is provided and accessRole is manager", () => {
    const managerTrip: Trip = { ...activeTrip, accessRole: CollaboratorRole.Manager };
    render(<NowCard trip={managerTrip} todayEvents={[]} onDeleteTrip={vi.fn()} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    expect(screen.getByRole("button", { name: /delete trip/i })).toBeInTheDocument();
  });

  it.each([CollaboratorRole.Editor, CollaboratorRole.Viewer])(
    "hides Delete trip for a %s even when onDeleteTrip is provided",
    (accessRole) => {
      const trip: Trip = { ...activeTrip, accessRole };
      render(<NowCard trip={trip} todayEvents={[]} onDeleteTrip={vi.fn()} dateFormat="MM/DD/YYYY" />, {
        wrapper: Wrapper,
      });
      expect(screen.queryByRole("button", { name: /delete trip/i })).not.toBeInTheDocument();
    }
  );

  it("hides Edit trip for a viewer even when onEditTrip is provided", () => {
    const trip: Trip = { ...activeTrip, accessRole: CollaboratorRole.Viewer };
    render(<NowCard trip={trip} todayEvents={[]} onEditTrip={vi.fn()} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    expect(screen.queryByRole("button", { name: /edit trip/i })).not.toBeInTheDocument();
  });

  it("shows Edit trip for an editor", () => {
    const trip: Trip = { ...activeTrip, accessRole: CollaboratorRole.Editor };
    render(<NowCard trip={trip} todayEvents={[]} onEditTrip={vi.fn()} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    expect(screen.getByRole("button", { name: /edit trip/i })).toBeInTheDocument();
  });

  it("renders PAST TRIP label for past trips", () => {
    const pastTrip: Trip = {
      version: 1,
      id: "trip-3",
      name: "Rome Vacation",
      status: "past",
      startDate: "2026-04-01",
      endDate: "2026-04-10",
    };
    render(<NowCard trip={pastTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getAllByText("PAST TRIP").length).toBeGreaterThanOrEqual(1);
  });

  it("renders collaborators AvatarStack when trip has collaborators", () => {
    const tripWithCollaborators: Trip = {
      ...activeTrip,
      collaborators: [
        { name: "Alice Smith", initials: "AS", username: "alice", role: "editor" },
        { name: "Bob Jones", initials: "BJ", username: "bob", role: "viewer" },
      ],
    };
    render(<NowCard trip={tripWithCollaborators} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByLabelText("Alice Smith, Bob Jones")).toBeInTheDocument();
  });

  it("shows a collaborator's photo in the avatar stack, initials for the rest", () => {
    const tripWithCollaborators: Trip = {
      ...activeTrip,
      collaborators: [
        {
          name: "Alice Smith",
          initials: "AS",
          username: "alice",
          role: "editor",
          image: "/api/storage/user-avatars/a/p.webp",
        },
        { name: "Bob Jones", initials: "BJ", username: "bob", role: "viewer" },
      ],
    };
    render(<NowCard trip={tripWithCollaborators} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    const stack = screen.getByLabelText("Alice Smith, Bob Jones");
    expect(stack.querySelector("img")).toHaveAttribute("src", "/api/storage/user-avatars/a/p.webp");
    expect(screen.queryByText("AS")).not.toBeInTheDocument();
    expect(screen.getByText("BJ")).toBeInTheDocument();
  });

  it("omits Now after a start-only event with nothing upcoming", () => {
    render(
      <NowCard
        trip={activeTrip}
        todayEvents={[{ version: 1, id: "ev-1", name: "Museum Visit", startAt: "2026-05-13T10:00:00Z", position: 0 }]}
        dateFormat="MM/DD/YYYY"
      />,
      { wrapper: Wrapper }
    );
    expect(screen.queryByText("Now")).not.toBeInTheDocument();
    expect(screen.queryByText("Museum Visit")).not.toBeInTheDocument();
    expect(screen.queryByText("Next Event")).not.toBeInTheDocument();
  });

  it("renders the literal stored event time unshifted under a non-UTC viewer timezone", () => {
    const originalTz = process.env.TZ;
    process.env.TZ = "America/Denver";
    try {
      const { container } = render(<NowCard trip={activeTrip} todayEvents={todayEvents} dateFormat="MM/DD/YYYY" />, {
        wrapper: Wrapper,
      });
      // ev-1 "Museum Visit" startAt is the literal-tagged "2026-05-13T10:00:00Z"
      expect(container.textContent).toContain("10:00 AM");
    } finally {
      process.env.TZ = originalTz;
    }
  });

  it("uses floating wall-clock comparisons for the summary card under a non-UTC viewer timezone", () => {
    const originalTz = process.env.TZ;
    process.env.TZ = "America/Denver";
    try {
      render(
        <NowCard
          trip={activeTrip}
          todayEvents={[{ version: 1, id: "ev-5", name: "Brunch", startAt: "2026-05-13T11:30:00Z", position: 0 }]}
          dateFormat="MM/DD/YYYY"
        />,
        { wrapper: Wrapper }
      );

      expect(screen.getByText("Next Event")).toBeInTheDocument();
      expect(screen.queryByText("Now")).not.toBeInTheDocument();
    } finally {
      process.env.TZ = originalTz;
    }
  });

  it("renders next event when no current event exists", () => {
    const futureEvents: TripEvent[] = [
      { version: 1, id: "ev-3", name: "Future Event", startAt: "2026-05-13T14:00:00Z", position: 0 },
    ];
    render(<NowCard trip={activeTrip} todayEvents={futureEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByText("Next Event")).toBeInTheDocument();
    expect(screen.getByText("Future Event")).toBeInTheDocument();
  });

  it("renders a DistanceTimePill for a next event that has coordinates", () => {
    mockUseRouteForEvent.mockReturnValue({
      routeResult: { status: "ready", distanceMeters: 500, durationSeconds: 300 },
      geolocationStatus: null,
    });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByRole("button", { name: /Open directions to Louvre Museum/ })).toBeInTheDocument();
  });

  it("does not render a DistanceTimePill for a Freeform next event with no coordinates", () => {
    const freeformEvents: TripEvent[] = [
      { version: 1, id: "ev-freeform", name: "Shopping", startAt: "2026-05-13T14:00:00Z", position: 0 },
    ];
    render(<NowCard trip={activeTrip} todayEvents={freeformEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByText("Shopping")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: /directions/i })).not.toBeInTheDocument();
  });

  it("renders the DistanceTimePill as a DOM sibling of the event Link, never nested inside it", () => {
    mockUseRouteForEvent.mockReturnValue({
      routeResult: { status: "ready", distanceMeters: 500, durationSeconds: 300 },
      geolocationStatus: null,
    });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    const pill = screen.getByRole("button", { name: /Open directions to Louvre Museum/ });
    const eventLink = screen.getByText("Louvre Museum").closest("a");
    expect(pill.closest("a")).toBeNull();
    expect(eventLink).not.toContainElement(pill);
  });

  it("opens External Maps when the ready-state DistanceTimePill is clicked", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    mockUseRouteForEvent.mockReturnValue({
      routeResult: { status: "ready", distanceMeters: 500, durationSeconds: 300 },
      geolocationStatus: null,
    });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    await user.click(screen.getByRole("button", { name: /Open directions to Louvre Museum/ }));
    expect(openSpy).toHaveBeenCalledWith(
      "https://www.google.com/maps/dir/?api=1&destination=48.8606,2.3376",
      "_blank",
      "noopener,noreferrer"
    );
    openSpy.mockRestore();
  });

  it("opens External Maps when the unavailable-state DistanceTimePill is clicked", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    mockUseRouteForEvent.mockReturnValue({ routeResult: { status: "unavailable" }, geolocationStatus: null });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    await user.click(screen.getByRole("button", { name: "Open maps for Louvre Museum" }));
    expect(openSpy).toHaveBeenCalledWith(
      "https://www.google.com/maps/dir/?api=1&destination=48.8606,2.3376",
      "_blank",
      "noopener,noreferrer"
    );
    openSpy.mockRestore();
  });

  it("prefers the located address over coordinates when opening External Maps", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    mockUseRouteForEvent.mockReturnValue({
      routeResult: { status: "ready", distanceMeters: 500, durationSeconds: 300 },
      geolocationStatus: null,
    });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationAddress: "Rue de Rivoli, 75001 Paris",
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    await user.click(screen.getByRole("button", { name: /Open directions to Louvre Museum/ }));
    expect(openSpy).toHaveBeenCalledWith(
      "https://www.google.com/maps/dir/?api=1&destination=Rue%20de%20Rivoli%2C%2075001%20Paris",
      "_blank",
      "noopener,noreferrer"
    );
    openSpy.mockRestore();
  });

  it("gives the ready-state DistanceTimePill an explicit 'Open directions' accessible name", () => {
    mockUseRouteForEvent.mockReturnValue({
      routeResult: { status: "ready", distanceMeters: 500, durationSeconds: 300 },
      geolocationStatus: null,
    });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByRole("button", { name: "Open directions to Louvre Museum, 5 min drive" })).toBeInTheDocument();
  });

  it("gives the unavailable-state DistanceTimePill an 'Open maps for' accessible name", () => {
    mockUseRouteForEvent.mockReturnValue({ routeResult: { status: "unavailable" }, geolocationStatus: null });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByRole("button", { name: "Open maps for Louvre Museum" })).toBeInTheDocument();
  });

  it("uses one route lookup for the next event when both summary rows have coordinates", () => {
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-current",
        name: "Museum Visit",
        startAt: "2026-05-13T10:00:00Z",
        endAt: "2026-05-13T12:30:00Z",
        position: 0,
        locationLat: 48.86,
        locationLng: 2.34,
      },
      {
        version: 1,
        id: "ev-next",
        name: "Dinner",
        startAt: "2026-05-13T19:00:00Z",
        position: 1,
        locationLat: 48.85,
        locationLng: 2.35,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });

    expect(mockUseRouteForEvent).toHaveBeenCalledTimes(1);
    expect(mockUseRouteForEvent).toHaveBeenCalledWith(locatedEvents[1], activeTrip.id, "drive");
  });

  it("keeps an External Maps action when geolocation is unavailable", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    mockUseRouteForEvent.mockReturnValue({ routeResult: null, geolocationStatus: null });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });

    await user.click(screen.getByRole("button", { name: "Open maps for Louvre Museum" }));
    expect(openSpy).toHaveBeenCalledWith(
      "https://www.google.com/maps/dir/?api=1&destination=48.8606,2.3376",
      "_blank",
      "noopener,noreferrer"
    );
    openSpy.mockRestore();
  });

  it("uses the trip's configured transit mode for the DistanceTimePill label", () => {
    mockUseRouteForEvent.mockReturnValue({
      routeResult: { status: "ready", distanceMeters: 500, durationSeconds: 300 },
      geolocationStatus: null,
    });
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];
    render(
      <NowCard trip={{ ...activeTrip, transitMode: "transit" }} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />,
      { wrapper: Wrapper }
    );
    expect(screen.getByText("500 m · 5 min transit")).toBeInTheDocument();
  });

  it("navigates to the trip detail page when the card background is clicked", async () => {
    const user = userEvent.setup();
    render(<NowCard trip={activeTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    await user.click(screen.getByTestId("now-card"));
    expect(mockRouterPush).toHaveBeenCalledWith(`/trips/${activeTrip.id}`);
  });

  it("does not navigate to the trip detail page when the event row is clicked", async () => {
    const user = userEvent.setup();
    render(<NowCard trip={activeTrip} todayEvents={todayEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    await user.click(screen.getByText("Museum Visit"));
    expect(mockRouterPush).not.toHaveBeenCalled();
  });

  it("renders weekday and time for a next event on a future day", () => {
    const { container } = render(
      <NowCard
        trip={activeTrip}
        todayEvents={todayEvents}
        summaryEvents={[
          { version: 1, id: "ev-current", name: "Museum Visit", startAt: "2026-05-13T10:00:00Z", position: 0 },
          { version: 1, id: "ev-future-day", name: "Temple Tour", startAt: "2026-05-14T14:00:00Z", position: 1 },
        ]}
        dateFormat="MM/DD/YYYY"
      />,
      { wrapper: Wrapper }
    );
    expect(screen.queryByText("Now")).not.toBeInTheDocument();
    expect(screen.getByText("Next Event")).toBeInTheDocument();
    expect(screen.getByText("Temple Tour")).toBeInTheDocument();
    expect(container.textContent).toContain("Thursday · 2:00 PM");
  });

  it("renders Now above Next Event when both current and next rows exist", () => {
    const { container } = render(
      <NowCard
        trip={activeTrip}
        todayEvents={[
          {
            version: 1,
            id: "ev-current",
            name: "Museum Visit",
            startAt: "2026-05-13T10:00:00Z",
            endAt: "2026-05-13T12:30:00Z",
            position: 0,
          },
          { version: 1, id: "ev-next", name: "Dinner", startAt: "2026-05-13T19:00:00Z", position: 1 },
        ]}
        dateFormat="MM/DD/YYYY"
      />,
      { wrapper: Wrapper }
    );

    const nowLabel = screen.getByText("Now");
    const nextLabel = screen.getByText("Next Event");

    expect(nowLabel.compareDocumentPosition(nextLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("Museum Visit")).toBeInTheDocument();
    expect(screen.getByText("Dinner")).toBeInTheDocument();
    expect(container.textContent).toContain("Ends at 12:30 PM");
  });

  it("does not render event section when no events exist", () => {
    render(<NowCard trip={activeTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.queryByText("Now")).not.toBeInTheDocument();
    expect(screen.queryByText("Next Event")).not.toBeInTheDocument();
  });

  it("does not render collaborators section when trip has no collaborators", () => {
    render(<NowCard trip={activeTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.queryByLabelText(/alice/i)).not.toBeInTheDocument();
  });

  it("renders ACTIVE TRIP label for active trips", () => {
    render(<NowCard trip={activeTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getAllByText("ACTIVE TRIP").length).toBeGreaterThanOrEqual(1);
  });

  it("renders UPCOMING TRIP label for upcoming trips", () => {
    render(<NowCard trip={upcomingTrip} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getAllByText("UPCOMING TRIP").length).toBeGreaterThanOrEqual(1);
  });

  it("shows 'No dates' when startDate and endDate are missing", () => {
    const tripNoDates: Trip = { version: 1, id: "trip-4", name: "No Date Trip", status: "active" };
    render(<NowCard trip={tripNoDates} todayEvents={[]} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.getByText("No dates")).toBeInTheDocument();
  });

  it("does not render event section when events have no startAt", () => {
    const eventsNoStart: TripEvent[] = [{ version: 1, id: "ev-4", name: "Open-ended", position: 0 }];
    render(<NowCard trip={activeTrip} todayEvents={eventsNoStart} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    expect(screen.queryByText("Open-ended")).not.toBeInTheDocument();
  });

  it("renders Linked Event with icon and badge when currently happening", () => {
    render(<NowCard trip={activeTrip} todayEvents={[linkedEventNow]} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    expect(screen.getByTestId("hotel-icon")).toBeInTheDocument();
    expect(screen.getByText("Linked")).toBeInTheDocument();
    expect(screen.getByText("Now")).toBeInTheDocument();
  });

  it("renders Linked Event with icon and badge when next up", () => {
    render(<NowCard trip={activeTrip} todayEvents={[linkedEventNextUp]} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    expect(screen.getByTestId("hotel-icon")).toBeInTheDocument();
    expect(screen.getByText("Linked")).toBeInTheDocument();
    expect(screen.getByText("Next Event")).toBeInTheDocument();
    expect(screen.queryByText("Now")).not.toBeInTheDocument();
  });

  it("uses single-button aria-label for Linked Event row", () => {
    render(<NowCard trip={activeTrip} todayEvents={[linkedEventNow]} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    const expectedLabel = `Check-in: ${formatAnchorDateTime(linkedEventNow.startAt!)} — Hotel Avenida Palace, Linked, opens Reservations`;
    const button = screen.getByRole("button", { name: expectedLabel });
    expect(button).toBeInTheDocument();
    for (const child of Array.from(button.children)) {
      expect(child).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("manual event preferred when chronologically current alongside Linked Event", () => {
    const manualEvent: TripEvent = {
      version: 1,
      id: "ev-manual",
      name: "Breakfast",
      startAt: "2026-05-13T10:00:00Z",
      endAt: "2026-05-13T12:30:00Z",
      position: 0,
    };
    const linkedEvent: TripEvent = { ...linkedEventNextUp, startAt: "2026-05-13T13:00:00Z" };
    render(<NowCard trip={activeTrip} todayEvents={[manualEvent, linkedEvent]} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    expect(screen.getByText("Breakfast")).toBeInTheDocument();
    expect(screen.getByText("Check-in — Hotel Avenida Palace")).toBeInTheDocument();
    const nowLabel = screen.getByText("Now");
    const nextLabel = screen.getByText("Next Event");
    expect(nowLabel.compareDocumentPosition(nextLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("manual event row is not a button", () => {
    render(<NowCard trip={activeTrip} todayEvents={todayEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
    const eventLink = screen.getByText("Museum Visit").closest("a");
    expect(eventLink).toBeInTheDocument();
    expect(screen.getByText("Museum Visit").closest("button")).not.toBeInTheDocument();
  });

  it("renders same-day Linked Event with flat aria-label (no separator in name)", () => {
    const sameDayLinked: TripEvent = {
      version: 1,
      id: "linked-same",
      tripId: "trip-1",
      name: "Hotel Avenida Palace",
      startAt: "2026-05-13T11:00:00Z",
      endAt: "2026-05-13T12:30:00Z",
      position: new Date("2026-05-13T11:00:00Z").getTime(),
      linkedReservationId: "res-same",
      reservationType: "lodging",
    };
    render(<NowCard trip={activeTrip} todayEvents={[sameDayLinked]} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    const expectedLabel = `Hotel Avenida Palace: ${formatAnchorDateTime(sameDayLinked.startAt!)}, Linked, opens Reservations`;
    const button = screen.getByRole("button", { name: expectedLabel });
    expect(button).toBeInTheDocument();
  });

  it("renders Linked Event with fallback aria-label when startAt is missing", () => {
    const noStartLinked: TripEvent = {
      version: 1,
      id: "linked-no-start",
      tripId: "trip-1",
      name: "Check-in — Hotel Avenida Palace",
      position: 0,
      linkedReservationId: "res-no-start",
      reservationType: "lodging",
    };
    render(<NowCard trip={activeTrip} todayEvents={[noStartLinked]} dateFormat="MM/DD/YYYY" />, {
      wrapper: Wrapper,
    });
    const expectedLabel = "Check-in — Hotel Avenida Palace, time not set, Linked, opens Reservations";
    const button = screen.getByRole("button", { name: expectedLabel });
    expect(button).toBeInTheDocument();
    expect(screen.getByText("Linked Event")).toBeInTheDocument();
    expect(screen.queryByText("Now")).not.toBeInTheDocument();
    expect(screen.queryByText("Next Event")).not.toBeInTheDocument();
  });

  it("calls onLinkedEventTap with the linked reservation id when the Linked Event row is tapped", async () => {
    const user = userEvent.setup();
    const onLinkedEventTap = vi.fn();
    render(
      <NowCard
        trip={activeTrip}
        todayEvents={[linkedEventNow]}
        onLinkedEventTap={onLinkedEventTap}
        dateFormat="MM/DD/YYYY"
      />,
      { wrapper: Wrapper }
    );
    await user.click(screen.getByText("Linked"));
    expect(onLinkedEventTap).toHaveBeenCalledWith("res-1");
  });

  describe("geo-hint pill", () => {
    const locatedEvents: TripEvent[] = [
      {
        version: 1,
        id: "ev-located",
        name: "Louvre Museum",
        startAt: "2026-05-13T14:00:00Z",
        position: 0,
        locationLat: 48.8606,
        locationLng: 2.3376,
      },
    ];

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("renders the geo-hint pill when geolocationStatus is prompt", () => {
      mockUseRouteForEvent.mockReturnValue({
        routeResult: null,
        geolocationStatus: { state: "prompt", permissionState: "prompt" },
      });
      render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
      expect(
        screen.getByRole("button", { name: "Enable location for directions to Louvre Museum" })
      ).toBeInTheDocument();
    });

    it("calls navigator.geolocation.getCurrentPosition when the geo-hint pill is tapped", async () => {
      const user = userEvent.setup();
      const getCurrentPosition = vi.fn();
      vi.stubGlobal("navigator", { ...navigator, geolocation: { getCurrentPosition } });
      mockUseRouteForEvent.mockReturnValue({
        routeResult: null,
        geolocationStatus: { state: "prompt", permissionState: "prompt" },
      });
      render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
      await user.click(screen.getByRole("button", { name: "Enable location for directions to Louvre Museum" }));
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    });

    it("renders the distance/time pill instead of the geo-hint when permission is granted", () => {
      mockUseRouteForEvent.mockReturnValue({
        routeResult: { status: "ready", distanceMeters: 500, durationSeconds: 300 },
        geolocationStatus: null,
      });
      render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
      expect(screen.queryByText("Enable location for directions")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Open directions to Louvre Museum/ })).toBeInTheDocument();
    });

    it("shows the blocked label when permission is denied", () => {
      mockUseRouteForEvent.mockReturnValue({
        routeResult: null,
        geolocationStatus: { state: "denied" },
      });
      render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
      expect(
        screen.getByRole("button", { name: "Location blocked for Louvre Museum — enable in browser settings" })
      ).toBeInTheDocument();
    });

    it("re-attempts geolocation when the denied-state pill is tapped again", async () => {
      const user = userEvent.setup();
      const getCurrentPosition = vi.fn();
      vi.stubGlobal("navigator", { ...navigator, geolocation: { getCurrentPosition } });
      mockUseRouteForEvent.mockReturnValue({
        routeResult: null,
        geolocationStatus: { state: "denied" },
      });
      render(<NowCard trip={activeTrip} todayEvents={locatedEvents} dateFormat="MM/DD/YYYY" />, { wrapper: Wrapper });
      await user.click(
        screen.getByRole("button", { name: "Location blocked for Louvre Museum — enable in browser settings" })
      );
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    });
  });
});
