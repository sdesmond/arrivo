import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { api, ApiClientError } from "@/lib/api/client";
import {
  retrieveLocation,
  searchLocations,
  type LocationSuggestion,
  type RetrievedLocation,
} from "@/lib/api/contract/locations";
import { CoverLocationSearch, type CoverLocationSearchProps } from "./cover-location-search";

const { mockSearch, mockRetrieve, push } = vi.hoisted(() => ({
  mockSearch: vi.fn(),
  mockRetrieve: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api: vi.fn((endpoint: { path: string }) => (endpoint.path === searchLocations.path ? mockSearch() : mockRetrieve())),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

function suggestion(placeName: string, mapboxId: string): LocationSuggestion {
  return { placeName, country: "France", countryCode: "FR", mapboxId };
}

function Harness({
  initialValue = "",
  activeLocation = null,
  onLocationSelected,
}: {
  initialValue?: string;
  activeLocation?: CoverLocationSearchProps["activeLocation"];
  onLocationSelected: CoverLocationSearchProps["onLocationSelected"];
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <CoverLocationSearch
      value={value}
      activeLocation={activeLocation}
      onValueChange={setValue}
      onLocationSelected={onLocationSelected}
    />
  );
}

const combobox = () => screen.getByRole("combobox");

async function advance(milliseconds = 300): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

async function typeAndWait(value: string): Promise<void> {
  fireEvent.change(combobox(), { target: { value } });
  await advance();
}

describe("CoverLocationSearch", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    let tokenCounter = 0;
    vi.spyOn(globalThis.crypto, "randomUUID").mockImplementation(() => {
      tokenCounter += 1;
      return `token-${tokenCounter}` as ReturnType<Crypto["randomUUID"]>;
    });
    mockSearch.mockResolvedValue({
      suggestions: [suggestion("Paris, France", "paris-fr"), suggestion("Paris, Texas, United States", "paris-tx")],
    });
    const location: RetrievedLocation = {
      name: "Paris",
      fullAddress: "Paris, France",
      placeName: "Paris, France",
      country: "France",
      countryCode: "FR",
      center: [2.35, 48.86],
    };
    mockRetrieve.mockResolvedValue({ location });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders a labelled, collapsed combobox", () => {
    render(<Harness onLocationSelected={vi.fn()} />);

    expect(screen.getByRole("combobox", { name: "Search location for photos" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("stops the input at the longest query Mapbox accepts", () => {
    render(<Harness onLocationSelected={vi.fn()} />);

    expect(combobox()).toHaveAttribute("maxLength", "256");
  });

  it("searches only after the debounce, with the trimmed query and session token", async () => {
    render(<Harness onLocationSelected={vi.fn()} />);

    fireEvent.change(combobox(), { target: { value: " Par " } });
    await advance(299);
    expect(mockSearch).not.toHaveBeenCalled();
    await advance(1);

    expect(api).toHaveBeenCalledExactlyOnceWith(searchLocations, {
      params: {},
      body: { query: "Par", mode: "destination", sessionToken: "token-1" },
    });
  });

  it("does not search short queries or the active location query", async () => {
    render(<Harness activeLocation={{ query: "Paris" }} onLocationSelected={vi.fn()} />);

    await typeAndWait("P");
    await typeAndWait("Paris");

    expect(mockSearch).not.toHaveBeenCalled();
  });

  it("closes the suggestions when the input returns to the active location's query", async () => {
    render(<Harness initialValue="Paris" activeLocation={{ query: "Paris" }} onLocationSelected={vi.fn()} />);
    await typeAndWait("Pari");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(combobox(), { key: "ArrowDown" });

    await typeAndWait("Paris");

    expect(mockSearch).toHaveBeenCalledOnce();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(combobox()).toHaveAttribute("aria-expanded", "false");
    expect(combobox()).not.toHaveAttribute("aria-activedescendant");
  });

  it("lists simplified suggestion names, at most five", async () => {
    mockSearch.mockResolvedValue({
      suggestions: Array.from({ length: 6 }, (_, index) =>
        suggestion(`Place ${index}, Region, Country`, `id-${index}`)
      ),
    });
    render(<Harness onLocationSelected={vi.fn()} />);

    await typeAndWait("Place");

    expect(screen.getAllByRole("option")).toHaveLength(5);
    expect(screen.getByRole("option", { name: "Place 0, Region" })).toBeInTheDocument();
    expect(combobox()).toHaveAttribute("aria-expanded", "true");
  });

  it("retrieves a clicked suggestion, reports its center and rotates the session token", async () => {
    const onLocationSelected = vi.fn();
    render(<Harness onLocationSelected={onLocationSelected} />);
    await typeAndWait("Par");

    await act(async () => {
      fireEvent.mouseDown(screen.getByRole("option", { name: "Paris, Texas" }));
    });

    expect(api).toHaveBeenNthCalledWith(1, searchLocations, {
      params: {},
      body: { query: "Par", mode: "destination", sessionToken: "token-1" },
    });
    expect(api).toHaveBeenNthCalledWith(2, retrieveLocation, {
      params: {},
      body: { mapboxId: "paris-tx", sessionToken: "token-1" },
    });
    expect(onLocationSelected).toHaveBeenCalledWith({ query: "Paris, Texas", center: [2.35, 48.86] });
    expect(combobox()).toHaveValue("Paris, Texas");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    await typeAndWait("Rome");
    expect(api).toHaveBeenLastCalledWith(searchLocations, {
      params: {},
      body: { query: "Rome", mode: "destination", sessionToken: expect.stringMatching(/^token-(?!1$)/) },
    });
  });

  it("moves the highlight with the arrow keys and selects with Enter", async () => {
    const onLocationSelected = vi.fn();
    render(<Harness onLocationSelected={onLocationSelected} />);
    await typeAndWait("Par");

    fireEvent.keyDown(combobox(), { key: "Enter" });
    expect(mockRetrieve).not.toHaveBeenCalled();

    fireEvent.keyDown(combobox(), { key: "ArrowDown" });
    fireEvent.keyDown(combobox(), { key: "ArrowDown" });
    fireEvent.keyDown(combobox(), { key: "ArrowDown" });
    expect(screen.getByRole("option", { name: "Paris, Texas" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(combobox(), { key: "ArrowUp" });
    fireEvent.keyDown(combobox(), { key: "ArrowUp" });
    expect(combobox()).toHaveAttribute("aria-activedescendant", "cover-image-search-suggestion-0");

    await act(async () => {
      fireEvent.keyDown(combobox(), { key: "Enter" });
    });

    expect(onLocationSelected).toHaveBeenCalledWith({ query: "Paris, France", center: [2.35, 48.86] });
  });

  it("ignores address suggestions in destination search", async () => {
    mockSearch.mockResolvedValue({
      suggestions: [{ name: "An address", fullAddress: "An address", mapboxId: "address" }],
    });
    render(<Harness onLocationSelected={vi.fn()} />);

    await typeAndWait("Par");

    expect(mockSearch).toHaveBeenCalledOnce();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });

  it("closes the suggestions on Escape without letting the key travel further", async () => {
    const onOuterKeyDown = vi.fn();
    render(
      <div onKeyDown={onOuterKeyDown}>
        <Harness onLocationSelected={vi.fn()} />
      </div>
    );
    await typeAndWait("Par");

    fireEvent.keyDown(combobox(), { key: "Escape" });

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onOuterKeyDown).not.toHaveBeenCalled();
  });

  it("shows a toast and no suggestions when the search fails", async () => {
    mockSearch.mockRejectedValue(new Error("down"));
    render(<Harness onLocationSelected={vi.fn()} />);

    await typeAndWait("Par");

    expect(toast.error).toHaveBeenCalledWith("Could not search locations");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  describe.each([
    ["unauthenticated", 401, "/sign-in"],
    ["mfa_enrollment_required", 403, "/mfa-enrollment"],
  ])("a %s response", (code, status, path) => {
    it("redirects after search without showing an error toast", async () => {
      mockSearch.mockRejectedValue(new ApiClientError(status, code, "Denied"));
      render(<Harness onLocationSelected={vi.fn()} />);

      await typeAndWait("Par");

      expect(push).toHaveBeenCalledExactlyOnceWith(path);
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("redirects after retrieve without selecting a fallback", async () => {
      mockRetrieve.mockRejectedValue(new ApiClientError(status, code, "Denied"));
      const onLocationSelected = vi.fn();
      render(<Harness onLocationSelected={onLocationSelected} />);
      await typeAndWait("Par");

      await act(async () => {
        fireEvent.mouseDown(screen.getByRole("option", { name: "Paris, France" }));
      });

      expect(push).toHaveBeenCalledExactlyOnceWith(path);
      expect(onLocationSelected).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    });
  });

  it("ignores a search result that arrives after the input changed", async () => {
    let finish!: (results: { suggestions: LocationSuggestion[] }) => void;
    mockSearch.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    render(<Harness onLocationSelected={vi.fn()} />);
    await typeAndWait("Par");

    fireEvent.change(combobox(), { target: { value: "Rome" } });
    await act(async () => {
      finish({ suggestions: [suggestion("Paris, France", "paris-fr")] });
    });

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  type Finish = (retrieval: ReturnType<typeof deferredRetrieve>) => void;

  const succeed: Finish = (retrieval) => retrieval.resolve([1, 2]);
  const fail: Finish = (retrieval) => retrieval.reject(new Error("down"));
  const loseSession: Finish = (retrieval) => retrieval.reject(new ApiClientError(401, "unauthenticated", "Denied"));

  /** A retrieve the test settles by hand. */
  function deferredRetrieve() {
    let resolve!: (center: [number, number]) => void;
    let reject!: (error: unknown) => void;
    mockRetrieve.mockReturnValueOnce(
      new Promise((resolvePromise, rejectPromise) => {
        resolve = (center) => resolvePromise({ location: { center } });
        reject = rejectPromise;
      })
    );
    return { resolve, reject };
  }

  function lastSearchToken(): string {
    const searches = vi.mocked(api).mock.calls.filter(([endpoint]) => endpoint.path === searchLocations.path);
    return (searches.at(-1)?.[1].body as { sessionToken: string }).sessionToken;
  }

  async function pick(name: string): Promise<void> {
    await act(async () => {
      fireEvent.mouseDown(screen.getByRole("option", { name }));
    });
  }

  async function settle(action: () => void): Promise<void> {
    await act(async () => {
      action();
    });
  }

  it("does not search for the picked name while the retrieve is pending", async () => {
    const retrieval = deferredRetrieve();
    render(<Harness onLocationSelected={vi.fn()} />);
    await typeAndWait("Par");

    await pick("Paris, Texas");
    await advance(1_000);

    expect(mockSearch).toHaveBeenCalledOnce();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await settle(() => retrieval.resolve([1, 2]));
    await advance(1_000);
    expect(mockSearch).toHaveBeenCalledOnce();
  });

  it("drops a debounced search when the pick leaves the input unchanged", async () => {
    deferredRetrieve();
    render(<Harness onLocationSelected={vi.fn()} />);
    await typeAndWait("Par");
    // The old suggestions are still listed while this search waits out its debounce.
    fireEvent.change(combobox(), { target: { value: "Paris, Texas" } });

    await pick("Paris, Texas");
    await advance(1_000);

    expect(mockSearch).toHaveBeenCalledOnce();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("ignores an in-flight search that answers after a pick left the input unchanged", async () => {
    deferredRetrieve();
    render(<Harness onLocationSelected={vi.fn()} />);
    await typeAndWait("Par");
    let finish!: (results: { suggestions: LocationSuggestion[] }) => void;
    mockSearch.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await typeAndWait("Paris, Texas");

    await pick("Paris, Texas");
    await settle(() => finish({ suggestions: [suggestion("Paris, Texas, United States", "paris-tx")] }));

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it.each([
    ["a failure", new Error("down")],
    ["a lost session", new ApiClientError(401, "unauthenticated", "Denied")],
  ])("ignores an in-flight search that rejects with %s after a pick left the input unchanged", async (_name, error) => {
    deferredRetrieve();
    render(<Harness onLocationSelected={vi.fn()} />);
    await typeAndWait("Par");
    let fail!: (reason: unknown) => void;
    mockSearch.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    await typeAndWait("Paris, Texas");

    await pick("Paris, Texas");
    await settle(() => fail(error));

    expect(toast.error).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("searches for a picked name again once the user has typed something else", async () => {
    deferredRetrieve();
    render(<Harness onLocationSelected={vi.fn()} />);
    await typeAndWait("Par");
    await pick("Paris, Texas");

    await typeAndWait("Rome");
    await typeAndWait("Paris, Texas");

    expect(mockSearch).toHaveBeenCalledTimes(3);
  });

  describe.each([
    ["succeeds", succeed],
    ["fails", fail],
    ["loses the session", loseSession],
  ])("a superseded retrieve that %s", (_name, finish) => {
    it("applies nothing after a later pick has settled", async () => {
      const first = deferredRetrieve();
      const second = deferredRetrieve();
      const onLocationSelected = vi.fn();
      render(<Harness onLocationSelected={onLocationSelected} />);
      await typeAndWait("Par");
      await pick("Paris, France");
      await typeAndWait("Pari");
      await pick("Paris, Texas");
      await settle(() => second.resolve([3, 4]));

      await settle(() => finish(first));

      expect(onLocationSelected).toHaveBeenCalledExactlyOnceWith({ query: "Paris, Texas", center: [3, 4] });
      expect(push).not.toHaveBeenCalled();
    });

    it("applies nothing while a later pick is still pending", async () => {
      const first = deferredRetrieve();
      deferredRetrieve();
      const onLocationSelected = vi.fn();
      render(<Harness onLocationSelected={onLocationSelected} />);
      await typeAndWait("Par");
      // Both options are clicked before the list closes.
      const texas = screen.getByRole("option", { name: "Paris, Texas" });
      await act(async () => {
        fireEvent.mouseDown(screen.getByRole("option", { name: "Paris, France" }));
        fireEvent.mouseDown(texas);
      });
      expect(mockRetrieve).toHaveBeenCalledTimes(2);

      await settle(() => finish(first));

      expect(onLocationSelected).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
    });

    it("applies nothing after the user types", async () => {
      const first = deferredRetrieve();
      const onLocationSelected = vi.fn();
      render(<Harness onLocationSelected={onLocationSelected} />);
      await typeAndWait("Par");
      await pick("Paris, France");
      fireEvent.change(combobox(), { target: { value: "Rome" } });

      await settle(() => finish(first));

      expect(onLocationSelected).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      expect(combobox()).toHaveValue("Rome");
    });
  });

  it.each([
    ["succeeds", succeed],
    ["fails", fail],
  ])("retrieves with the search's token and searches with a new one when the retrieve %s", async (_name, finish) => {
    const retrieval = deferredRetrieve();
    render(<Harness onLocationSelected={vi.fn()} />);
    await typeAndWait("Par");
    await pick("Paris, Texas");

    expect(api).toHaveBeenLastCalledWith(retrieveLocation, {
      params: {},
      body: { mapboxId: "paris-tx", sessionToken: "token-1" },
    });

    // The next search starts its own session even while the retrieve is still pending.
    await typeAndWait("Rome");
    const nextToken = lastSearchToken();
    expect(nextToken).not.toBe("token-1");

    await settle(() => finish(retrieval));
    await typeAndWait("Lyon");
    expect(lastSearchToken()).toBe(nextToken);
  });

  it.each(["P", "", " P "])("closes the suggestions when the input drops to %j", async (value) => {
    render(<Harness onLocationSelected={vi.fn()} />);
    await typeAndWait("Par");
    fireEvent.keyDown(combobox(), { key: "ArrowDown" });

    fireEvent.change(combobox(), { target: { value } });

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(combobox()).toHaveAttribute("aria-expanded", "false");
    expect(combobox()).not.toHaveAttribute("aria-activedescendant");
  });

  it("does not list suggestions with a blank label, and fills the list from those that follow", async () => {
    mockSearch.mockResolvedValue({
      suggestions: [
        suggestion("", "blank"),
        suggestion("  ", "spaces"),
        ...Array.from({ length: 5 }, (_, index) => suggestion(`Place ${index}`, `id-${index}`)),
      ],
    });
    render(<Harness onLocationSelected={vi.fn()} />);

    await typeAndWait("Place");

    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Place 0",
      "Place 1",
      "Place 2",
      "Place 3",
      "Place 4",
    ]);
  });

  it("gives the input and every suggestion a row at least 44px tall", async () => {
    render(<Harness onLocationSelected={vi.fn()} />);

    expect(combobox()).toHaveClass("min-h-11");
    await typeAndWait("Par");

    for (const option of screen.getAllByRole("option")) {
      expect(option).toHaveClass("flex", "min-h-11", "items-center");
    }
  });

  it("reports the query without a center when the retrieve fails", async () => {
    mockRetrieve.mockRejectedValue(new Error("down"));
    const onLocationSelected = vi.fn();
    render(<Harness onLocationSelected={onLocationSelected} />);
    await typeAndWait("Par");

    await act(async () => {
      fireEvent.mouseDown(screen.getByRole("option", { name: "Paris, France" }));
    });

    expect(onLocationSelected).toHaveBeenCalledWith({ query: "Paris, France" });
    expect(toast.error).not.toHaveBeenCalled();
  });
});
