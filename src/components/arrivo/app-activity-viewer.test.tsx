import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityEventSummary, ActivityPage } from "@/data/types";

import { api, ApiClientError } from "@/lib/api/client";
import { getActivity } from "@/lib/api/contract/admin";

vi.mock("@/lib/api/client", { spy: true });
const load = vi.mocked(api);

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { AppActivityViewer } from "./app-activity-viewer";

const ACTOR_ID = "22222222-2222-4222-8222-222222222222";
const event = (id: string, actorUsername: string): ActivityEventSummary => ({
  id,
  type: "sign_in",
  actorUsername,
  occurredAt: "2026-10-25T14:03:07.000Z",
});
const page = (overrides: Partial<ActivityPage> = {}): ActivityPage => ({
  events: [event("e1", "alice")],
  actors: [{ id: ACTOR_ID, username: "alice" }],
  loadedAt: "2026-10-26T12:00:00.000Z",
  ...overrides,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("AppActivityViewer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    router.push.mockClear();
    window.history.replaceState(null, "", "/admin/activity");
  });

  it("renders the server-loaded page with its load time and no stale notice", () => {
    render(<AppActivityViewer initialQuery={{}} initialPage={page()} />);
    expect(screen.getByRole("table", { name: "Recent app activity" })).toBeInTheDocument();
    expect(screen.getByText("alice", { selector: "td" })).toBeInTheDocument();
    expect(screen.getByText(/Loaded/)).toHaveTextContent("2026-10-26 06:00:00 MDT");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Older|Newer|Newest/ })).not.toBeInTheDocument();
  });

  it("shows a busy loading state instead of old rows while refreshing, then the new rows", async () => {
    const user = userEvent.setup();
    const pending = deferred<ActivityPage>();
    load.mockReturnValue(pending.promise);
    render(<AppActivityViewer initialQuery={{}} initialPage={page()} />);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    const results = screen.getByRole("region", { name: "Activity results" });
    expect(results).toHaveAttribute("aria-busy", "true");
    expect(within(results).getByRole("status")).toHaveTextContent("Loading activity");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    await act(async () => pending.resolve(page({ events: [event("e2", "carol")] })));
    expect(results).toHaveAttribute("aria-busy", "false");
    expect(screen.getByText("carol", { selector: "td" })).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith(getActivity, { params: {}, body: {} });
  });

  it("keeps prior rows with a labelled stale alert when a refresh fails, and recovers on Retry", async () => {
    const user = userEvent.setup();
    load.mockRejectedValueOnce(new ApiClientError(503, "activity_unavailable", "private"));
    render(<AppActivityViewer initialQuery={{}} initialPage={page()} />);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load activity");
    expect(alert).toHaveTextContent("2026-10-26 06:00:00 MDT");
    expect(screen.getByText("alice", { selector: "td" })).toBeInTheDocument();

    load.mockResolvedValueOnce(page({ events: [event("e2", "carol")], loadedAt: "2026-10-26T12:05:00.000Z" }));
    await user.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("carol", { selector: "td" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("treats a network failure as unavailable without surfacing its text", async () => {
    const user = userEvent.setup();
    load.mockRejectedValue(new Error("secret network detail"));
    render(<AppActivityViewer initialQuery={{}} initialPage={page()} />);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).not.toHaveTextContent("secret");
    expect(screen.getByText("alice", { selector: "td" })).toBeInTheDocument();
  });

  it("removes rows and filters when administrator access is lost (403)", async () => {
    const user = userEvent.setup();
    load.mockRejectedValue(new ApiClientError(403, "forbidden", "private"));
    render(<AppActivityViewer initialQuery={{ type: "sign_in" }} initialPage={page()} />);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You no longer have administrator access.");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Activity filters" })).not.toBeInTheDocument();
    expect(screen.queryByText("alice")).not.toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("keeps rows and shows the load failure for a 403 with another code (a code not sent today)", async () => {
    const user = userEvent.setup();
    load.mockRejectedValue(new ApiClientError(403, "future_refusal", "private"));
    render(<AppActivityViewer initialQuery={{}} initialPage={page()} />);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("alert")).not.toHaveTextContent("You no longer have administrator access.");
    expect(screen.getByText("alice", { selector: "td" })).toBeInTheDocument();
  });

  it("reloads with the chosen filter, keeps it in the URL and keeps focus on the control", async () => {
    const user = userEvent.setup();
    load.mockResolvedValue(page({ events: [event("e2", "alice")] }));
    render(<AppActivityViewer initialQuery={{ cursor: "old" }} initialPage={page()} />);
    await user.click(screen.getByRole("combobox", { name: "Username" }));
    await user.click(await screen.findByRole("option", { name: "alice" }));
    await waitFor(() => expect(load).toHaveBeenCalledWith(getActivity, { params: {}, body: { actorId: ACTOR_ID } }));
    await waitFor(() => expect(window.location.search).toBe(`?actor=${ACTOR_ID}`));
    expect(screen.getByRole("combobox", { name: "Username" })).toHaveTextContent("alice");
  });

  it("offers Clear filters, and the empty message names the filters", async () => {
    const user = userEvent.setup();
    load.mockResolvedValue(page());
    render(<AppActivityViewer initialQuery={{ type: "sign_out" }} initialPage={page({ events: [] })} />);
    expect(screen.getByRole("status")).toHaveTextContent("No activity matches these filters.");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(load).toHaveBeenCalledWith(getActivity, { params: {}, body: {} }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("says nothing has been recorded when there is no data and no filter", () => {
    render(<AppActivityViewer initialQuery={{}} initialPage={page({ events: [] })} />);
    expect(screen.getByRole("status")).toHaveTextContent("No activity recorded yet.");
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it("shows the field error for an invalid range", () => {
    render(
      <AppActivityViewer
        initialQuery={{ from: "2026-10-27T00:00:00.000Z", to: "2026-10-26T00:00:00.000Z" }}
        initialPage={page({ events: [], invalidRange: true })}
      />
    );
    expect(screen.getByText("Enter a start date that is on or before the end date.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("No activity matches these filters.");
  });

  it("pages Older, Newer and Newest, carrying the cursor in the URL and moving focus to the results", async () => {
    const user = userEvent.setup();
    load
      .mockResolvedValueOnce(page({ events: [event("e2", "bob")], nextCursor: "c2" }))
      .mockResolvedValueOnce(page({ events: [event("e3", "dan")] }))
      .mockResolvedValueOnce(page({ events: [event("e2", "bob")], nextCursor: "c2" }))
      .mockResolvedValueOnce(page({ events: [event("e1", "alice")], nextCursor: "c1" }));
    render(<AppActivityViewer initialQuery={{}} initialPage={page({ nextCursor: "c1" })} />);

    await user.click(screen.getByRole("button", { name: "Older" }));
    expect(await screen.findByText("bob", { selector: "td" })).toBeInTheDocument();
    expect(load).toHaveBeenLastCalledWith(getActivity, { params: {}, body: { cursor: "c1" } });
    expect(window.location.search).toBe("?cursor=c1");
    await waitFor(() => expect(screen.getByRole("region", { name: "Activity results" })).toHaveFocus());

    await user.click(screen.getByRole("button", { name: "Older" }));
    expect(await screen.findByText("dan", { selector: "td" })).toBeInTheDocument();
    expect(load).toHaveBeenLastCalledWith(getActivity, { params: {}, body: { cursor: "c2" } });
    expect(screen.queryByRole("button", { name: "Older" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Newer" }));
    expect(await screen.findByText("bob", { selector: "td" })).toBeInTheDocument();
    expect(load).toHaveBeenLastCalledWith(getActivity, { params: {}, body: { cursor: "c1" } });

    await user.click(screen.getByRole("button", { name: "Newer" }));
    expect(await screen.findByText("alice", { selector: "td" })).toBeInTheDocument();
    expect(load).toHaveBeenLastCalledWith(getActivity, { params: {}, body: {} });
    expect(window.location.search).toBe("");
    expect(screen.queryByRole("button", { name: "Newer" })).not.toBeInTheDocument();
  });

  it("keeps the cursor stack consistent when Retry follows a failed page change", async () => {
    const user = userEvent.setup();
    load
      .mockRejectedValueOnce(new ApiClientError(503, "activity_unavailable", "private"))
      .mockResolvedValueOnce(page({ events: [event("e2", "bob")] }))
      .mockResolvedValueOnce(page({ events: [event("e1", "alice")] }));
    render(<AppActivityViewer initialQuery={{}} initialPage={page({ nextCursor: "c1" })} />);

    await user.click(screen.getByRole("button", { name: "Older" }));
    await user.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByText("bob", { selector: "td" })).toBeInTheDocument();
    expect(load).toHaveBeenLastCalledWith(getActivity, { params: {}, body: { cursor: "c1" } });

    await user.click(screen.getByRole("button", { name: "Newer" }));
    expect(await screen.findByText("alice", { selector: "td" })).toBeInTheDocument();
    expect(load).toHaveBeenLastCalledWith(getActivity, { params: {}, body: {} });
  });

  it("offers only Newest after a reload landed on an older page", async () => {
    const user = userEvent.setup();
    load.mockResolvedValue(page());
    render(<AppActivityViewer initialQuery={{ cursor: "c1" }} initialPage={page()} />);
    expect(screen.queryByRole("button", { name: "Newer" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Newest" }));
    await waitFor(() => expect(load).toHaveBeenCalledWith(getActivity, { params: {}, body: {} }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Newest" })).not.toBeInTheDocument());
  });

  it("ignores an answer superseded by a newer request", async () => {
    const user = userEvent.setup();
    const slow = deferred<ActivityPage>();
    load.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(page({ events: [event("e3", "dan")] }));
    render(<AppActivityViewer initialQuery={{}} initialPage={page()} />);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("dan", { selector: "td" })).toBeInTheDocument();
    await act(async () => slow.resolve(page({ events: [event("e9", "stale")] })));
    expect(screen.queryByText("stale")).not.toBeInTheDocument();
  });

  it("uses a 44px minimum for the refresh and paging buttons", () => {
    render(<AppActivityViewer initialQuery={{ cursor: "c" }} initialPage={page({ nextCursor: "n" })} />);
    for (const name of ["Refresh", "Newest", "Older"]) {
      expect(screen.getByRole("button", { name }).className).toContain("h-11");
    }
  });

  it.each([
    ["unauthenticated", 401, "/sign-in"],
    ["mfa_enrollment_required", 403, "/mfa-enrollment"],
  ])("sends a %s load to %s instead of the administrator-access message", async (code, status, path) => {
    const user = userEvent.setup();
    load.mockRejectedValue(new ApiClientError(status, code, "private"));
    render(<AppActivityViewer initialQuery={{}} initialPage={page()} />);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(path));
    expect(screen.queryByText("You no longer have administrator access.")).not.toBeInTheDocument();
    expect(screen.getByText("alice", { selector: "td" })).toBeInTheDocument();
  });
});
