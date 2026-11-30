import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CoverImageSearchResult } from "@/data/types";
import {
  retrieveLocation,
  searchLocations,
  type LocationSuggestion,
  type RetrievedLocation,
} from "@/lib/api/contract/locations";

const mockSearchCoverImages = vi.fn();
const mockResolveDestinationCenter = vi.fn();
const mockSearchLocations = vi.fn();
const mockRetrieveLocation = vi.fn();

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  api: vi.fn(
    (
      endpoint: { path: string },
      input: { body: { query?: string; name?: string; page?: number; perPage?: number } }
    ) => {
      if (endpoint.path === searchLocations.path) return mockSearchLocations();
      if (endpoint.path === retrieveLocation.path) return mockRetrieveLocation();
      return endpoint.path.endsWith("/destination")
        ? mockResolveDestinationCenter(input.body.name).then((center: unknown) => ({ center }))
        : mockSearchCoverImages(input.body.query, { page: input.body.page, perPage: input.body.perPage }).then(
            (images: unknown) => ({ images })
          );
    }
  ),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

import { CoverImagePickerSearchTab } from "./cover-image-picker-search-tab";
import { toast } from "sonner";
import { api } from "@/lib/api/client";
import { searchCoverImages, resolveDestinationCenter } from "@/lib/api/contract/cover-images";

function makeImage(id: string): CoverImageSearchResult {
  return {
    id,
    url: `https://img.example.com/${id}.jpg`,
    photographer: `Photographer ${id}`,
    photographerUrl: `https://unsplash.com/@${id}`,
    alt: `Alt ${id}`,
  };
}

function makeImages(count: number): CoverImageSearchResult[] {
  return Array.from({ length: count }, (_, i) => makeImage(`img-${i + 1}`));
}

const defaultProps = {
  onImageSelected: vi.fn(),
};

function mockSuggestion(overrides?: Partial<LocationSuggestion>): LocationSuggestion {
  return {
    placeName: "Paris, France",
    country: "France",
    countryCode: "FR",
    mapboxId: "mapbox-paris",
    ...overrides,
  };
}

const parisLocation: RetrievedLocation = {
  name: "Paris",
  fullAddress: "Paris, France",
  placeName: "Paris, France",
  country: "France",
  countryCode: "FR",
  center: [2.35, 48.86],
};

describe("CoverImagePickerSearchTab", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchCoverImages.mockResolvedValue([]);
    mockResolveDestinationCenter.mockResolvedValue(null);
    mockSearchLocations.mockResolvedValue({ suggestions: [] });
    mockRetrieveLocation.mockResolvedValue({ location: parisLocation });
  });

  it("renders without crypto.randomUUID, as on a plain-HTTP origin", () => {
    vi.stubGlobal("crypto", { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });

    try {
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

      expect(screen.getByRole("combobox")).toHaveValue("Paris");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("pre-fills the search input with destinationName", () => {
    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    expect(screen.getByRole("combobox")).toHaveValue("Paris");
  });

  it("leaves search input empty when destinationName is absent", () => {
    render(<CoverImagePickerSearchTab {...defaultProps} />);

    expect(screen.getByRole("combobox")).toHaveValue("");
  });

  it("does not call searchCoverImages when destinationName is absent", async () => {
    render(<CoverImagePickerSearchTab {...defaultProps} />);

    await act(async () => {});
    expect(mockSearchCoverImages).not.toHaveBeenCalled();
  });

  it("calls searchCoverImages with the destination name on mount", async () => {
    mockSearchCoverImages.mockResolvedValue(makeImages(2));

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(mockSearchCoverImages).toHaveBeenCalledWith("Paris", expect.objectContaining({ page: 1 }));
      expect(api).toHaveBeenCalledWith(searchCoverImages, {
        params: {},
        body: { query: "Paris", page: 1, perPage: 19 },
      });
    });
  });

  it("shows a loading spinner while images are fetching", async () => {
    let resolveLoad!: (v: CoverImageSearchResult[]) => void;
    mockResolveDestinationCenter.mockResolvedValue(null);
    mockSearchCoverImages.mockReturnValue(new Promise((res) => (resolveLoad = res)));

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(screen.getByRole("status", { name: /loading images/i })).toBeInTheDocument();
    });

    await act(async () => {
      resolveLoad([]);
    });
  });

  it("calls resolveDestinationCenter when no center prop is provided", async () => {
    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(mockResolveDestinationCenter).toHaveBeenCalledWith("Paris");
      expect(api).toHaveBeenCalledWith(resolveDestinationCenter, { params: {}, body: { name: "Paris" } });
    });
  });

  it("skips resolveDestinationCenter when center prop is provided", async () => {
    const center: [number, number] = [2.347, 48.859];
    mockSearchCoverImages.mockResolvedValue([]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" center={center} />);

    await waitFor(() => {
      expect(mockSearchCoverImages).toHaveBeenCalled();
    });
    expect(mockResolveDestinationCenter).not.toHaveBeenCalled();
  });

  it("shows map tile when center prop is provided", async () => {
    const center: [number, number] = [2.347, 48.859];
    mockSearchCoverImages.mockResolvedValue([]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" center={center} />);

    await waitFor(() => {
      expect(screen.getByTitle("Map view")).toBeInTheDocument();
    });
  });

  it("shows map tile when center is resolved from destination name", async () => {
    mockResolveDestinationCenter.mockResolvedValue([2.347, 48.859]);
    mockSearchCoverImages.mockResolvedValue([]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(screen.getByTitle("Map view")).toBeInTheDocument();
    });
  });

  it("does not show map tile when center cannot be resolved", async () => {
    mockResolveDestinationCenter.mockResolvedValue(null);
    mockSearchCoverImages.mockResolvedValue([]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });
    expect(screen.queryByTitle("Map view")).not.toBeInTheDocument();
  });

  it("still loads photos, without a map tile, when destination lookup fails", async () => {
    mockResolveDestinationCenter.mockRejectedValue(new Error("Mapbox search budget exhausted"));
    mockSearchCoverImages.mockResolvedValue([makeImage("img-1")]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /Alt img-1/ }).length).toBeGreaterThan(0);
    });
    expect(mockSearchCoverImages).toHaveBeenCalledWith("Paris", expect.any(Object));
    expect(screen.queryByTitle("Map view")).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("map tile button URL includes the provided coordinates", async () => {
    const center: [number, number] = [2.347, 48.859];
    const onImageSelected = vi.fn();
    mockSearchCoverImages.mockResolvedValue([]);

    const user = userEvent.setup();
    render(<CoverImagePickerSearchTab destinationName="Paris" center={center} onImageSelected={onImageSelected} />);

    await waitFor(() => {
      expect(screen.getByTitle("Map view")).toBeInTheDocument();
    });

    await user.click(screen.getByTitle("Map view"));
    expect(onImageSelected).toHaveBeenCalledWith(expect.stringContaining("/api/v1/maps/static"));
    expect(onImageSelected).toHaveBeenCalledWith(expect.stringContaining("lng=2.347"));
    expect(onImageSelected).toHaveBeenCalledWith(expect.stringContaining("lat=48.859"));
  });

  it("renders image buttons after a successful load", async () => {
    mockSearchCoverImages.mockResolvedValue([makeImage("paris-1"), makeImage("paris-2")]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Alt paris-1" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Alt paris-2" })).toBeInTheDocument();
    });
  });

  it("calls onImageSelected with photographer metadata when a photo is clicked", async () => {
    const onImageSelected = vi.fn();
    mockSearchCoverImages.mockResolvedValue([makeImage("test-img")]);

    const user = userEvent.setup();
    render(<CoverImagePickerSearchTab destinationName="Paris" onImageSelected={onImageSelected} />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Alt test-img" })).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: "Alt test-img" }));
    expect(onImageSelected).toHaveBeenCalledWith({
      url: "https://img.example.com/test-img.jpg",
      photographer: "Photographer test-img",
      photographerUrl: "https://unsplash.com/@test-img",
    });
  });

  it("shows 'No images found' when search returns empty results and there is no map tile", async () => {
    mockResolveDestinationCenter.mockResolvedValue(null);
    mockSearchCoverImages.mockResolvedValue([]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(screen.getByText("No images found")).toBeInTheDocument();
    });
  });

  it("shows error toast and empty state when searchCoverImages rejects", async () => {
    mockSearchCoverImages.mockRejectedValue(new Error("network error"));

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Could not load images");
      expect(screen.getByText("No images found")).toBeInTheDocument();
    });
  });

  it("hides an image from the grid when its onError fires", async () => {
    mockSearchCoverImages.mockResolvedValue([makeImage("good"), makeImage("broken")]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Alt broken" })).toBeInTheDocument();
    });

    act(() => {
      fireEvent.error(screen.getByAltText("Alt broken"));
    });

    expect(screen.queryByRole("button", { name: "Alt broken" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Alt good" })).toBeInTheDocument();
  });

  it("hides the map tile when the map tile image fails to load", async () => {
    const center: [number, number] = [2.347, 48.859];
    mockSearchCoverImages.mockResolvedValue([]);

    render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" center={center} />);

    await waitFor(() => {
      expect(screen.getByTitle("Map view")).toBeInTheDocument();
    });

    const callsBefore = mockSearchCoverImages.mock.calls.length;

    act(() => {
      fireEvent.error(screen.getByAltText("Map view of Paris"));
    });

    await waitFor(() => {
      expect(screen.queryByTitle("Map view")).not.toBeInTheDocument();
    });
    expect(mockSearchCoverImages.mock.calls.length).toBe(callsBefore);
  });

  describe("superseded location", () => {
    const lyonLocation: RetrievedLocation = {
      name: "Lyon",
      fullAddress: "Lyon, France",
      placeName: "Lyon, France",
      country: "France",
      countryCode: "FR",
      center: [4.83, 45.76],
    };

    function createDeferred<Value>() {
      let resolve!: (value: Value) => void;
      let reject!: (reason: Error) => void;
      const promise = new Promise<Value>((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
      });
      return { promise, resolve, reject };
    }

    async function pickLyon() {
      mockSearchLocations.mockResolvedValue({
        suggestions: [mockSuggestion({ placeName: "Lyon, France", mapboxId: "mapbox-lyon" })],
      });
      mockRetrieveLocation.mockResolvedValue({ location: lyonLocation });
      fireEvent.change(screen.getByRole("combobox"), { target: { value: "Lyon" } });
      fireEvent.mouseDown(await screen.findByRole("option", { name: "Lyon, France" }));
    }

    async function chooseLyon() {
      await pickLyon();
      await screen.findByRole("button", { name: "Alt lyon" });
    }

    async function expectOnlyLyon() {
      expect(screen.getByRole("button", { name: "Alt lyon" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Alt paris" })).not.toBeInTheDocument();
      expect(screen.queryByRole("status", { name: /loading images/i })).not.toBeInTheDocument();
      expect(toast.error).not.toHaveBeenCalled();
      await userEvent.setup().click(screen.getByTitle("Map view"));
      expect(defaultProps.onImageSelected).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("lng=4.83&lat=45.76")
      );
    }

    type Deferred<Value> = ReturnType<typeof createDeferred<Value>>;

    it.each([
      ["succeeds", (lookup: Deferred<[number, number]>) => lookup.resolve([2.35, 48.86])],
      ["fails", (lookup: Deferred<[number, number]>) => lookup.reject(new Error("lookup failed"))],
    ])("drops an earlier destination lookup that %s after a second location is chosen", async (_label, settle) => {
      const lookup = createDeferred<[number, number]>();
      mockResolveDestinationCenter.mockReturnValueOnce(lookup.promise);
      mockSearchCoverImages.mockResolvedValue([makeImage("lyon")]);
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);
      expect(mockResolveDestinationCenter).toHaveBeenCalledExactlyOnceWith("Paris");

      await chooseLyon();
      await act(async () => {
        settle(lookup);
      });

      expect(mockSearchCoverImages).toHaveBeenCalledExactlyOnceWith("Lyon, France", expect.any(Object));
      await expectOnlyLyon();
    });

    it.each([
      ["succeeds", (search: Deferred<CoverImageSearchResult[]>) => search.resolve([makeImage("paris")])],
      ["fails", (search: Deferred<CoverImageSearchResult[]>) => search.reject(new Error("search failed"))],
    ])("drops an earlier photo search that %s after a second location is chosen", async (_label, settle) => {
      const search = createDeferred<CoverImageSearchResult[]>();
      mockSearchCoverImages.mockReturnValueOnce(search.promise).mockResolvedValue([makeImage("lyon")]);
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" center={[2.35, 48.86]} />);
      expect(mockSearchCoverImages).toHaveBeenCalledExactlyOnceWith("Paris", expect.any(Object));

      await chooseLyon();
      await act(async () => {
        settle(search);
      });

      await expectOnlyLyon();
    });

    it("keeps loading when an earlier photo search settles while the second location is still pending", async () => {
      const earlier = createDeferred<CoverImageSearchResult[]>();
      const later = createDeferred<CoverImageSearchResult[]>();
      mockSearchCoverImages.mockReturnValueOnce(earlier.promise).mockReturnValueOnce(later.promise);
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" center={[2.35, 48.86]} />);

      await pickLyon();
      await waitFor(() => expect(mockSearchCoverImages).toHaveBeenCalledTimes(2));
      await act(async () => {
        earlier.resolve([makeImage("paris")]);
      });

      expect(screen.getByRole("status", { name: /loading images/i })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Alt paris" })).not.toBeInTheDocument();

      await act(async () => {
        later.resolve([makeImage("lyon")]);
      });
      await expectOnlyLyon();
    });
  });

  describe("location autocomplete", () => {
    it("calls searchLocations when user types 2+ characters", async () => {
      mockSearchLocations.mockResolvedValue({ suggestions: [mockSuggestion()] });

      const user = userEvent.setup();
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="" />);

      const input = screen.getByRole("combobox");
      await user.type(input, "Pa");

      await waitFor(
        () => {
          expect(api).toHaveBeenCalledWith(searchLocations, {
            params: {},
            body: { query: "Pa", mode: "destination", sessionToken: expect.any(String) },
          });
        },
        { timeout: 500 }
      );
    });

    it("does not call searchLocations when typing fewer than 2 characters", async () => {
      const user = userEvent.setup();
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="" />);

      const input = screen.getByRole("combobox");
      await user.type(input, "P");

      await act(async () => {});
      expect(mockSearchLocations).not.toHaveBeenCalled();
    });

    it("does not call searchLocations when typing equals the active location query", async () => {
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

      await act(async () => {});
      expect(mockSearchLocations).not.toHaveBeenCalled();
    });

    it("shows suggestions when searchLocations returns results", async () => {
      mockSearchLocations.mockResolvedValue({
        suggestions: [
          mockSuggestion({ placeName: "Paris, France" }),
          mockSuggestion({ placeName: "Paris, Texas, United States", mapboxId: "mapbox-paris-tx" }),
        ],
      });

      const user = userEvent.setup();
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="" />);

      const input = screen.getByRole("combobox");
      await user.type(input, "Paris");

      await waitFor(
        () => {
          expect(screen.getByText("Paris, France")).toBeInTheDocument();
          expect(screen.getByText("Paris, Texas")).toBeInTheDocument();
        },
        { timeout: 500 }
      );
    });

    it("calls retrieveLocation and updates images when suggestion is selected", async () => {
      mockSearchLocations.mockResolvedValue({ suggestions: [mockSuggestion()] });
      mockSearchCoverImages.mockResolvedValue([makeImage("paris-pic")]);

      const user = userEvent.setup();
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="" />);

      const input = screen.getByRole("combobox");
      await user.type(input, "Paris");

      await waitFor(
        () => {
          expect(screen.getByText("Paris, France")).toBeInTheDocument();
        },
        { timeout: 500 }
      );

      await user.click(screen.getByText("Paris, France"));

      await waitFor(() => {
        expect(api).toHaveBeenCalledWith(retrieveLocation, {
          params: {},
          body: { mapboxId: "mapbox-paris", sessionToken: expect.any(String) },
        });
        expect(mockSearchCoverImages).toHaveBeenCalledWith("Paris, France", expect.objectContaining({ page: 1 }));
        expect(screen.getByRole("button", { name: "Alt paris-pic" })).toBeInTheDocument();
      });
    });

    it("selects a map tile with the retrieved center", async () => {
      mockSearchLocations.mockResolvedValue({ suggestions: [mockSuggestion()] });

      const user = userEvent.setup();
      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="" />);

      const input = screen.getByRole("combobox");
      await user.type(input, "Paris");

      await waitFor(
        () => {
          expect(screen.getByText("Paris, France")).toBeInTheDocument();
        },
        { timeout: 500 }
      );

      await user.click(screen.getByText("Paris, France"));

      await user.click(await screen.findByTitle("Map view"));
      expect(defaultProps.onImageSelected).toHaveBeenCalledWith(expect.stringContaining("lng=2.35&lat=48.86"));
      expect(mockResolveDestinationCenter).not.toHaveBeenCalled();
    });

    it("offers photos when retrieving a suggestion fails", async () => {
      mockSearchLocations.mockResolvedValue({ suggestions: [mockSuggestion()] });
      mockRetrieveLocation.mockRejectedValue(new Error("Retrieve failed"));
      mockSearchCoverImages.mockResolvedValue([makeImage("paris-pic")]);

      vi.useFakeTimers();
      try {
        render(<CoverImagePickerSearchTab {...defaultProps} />);
        fireEvent.change(screen.getByRole("combobox"), { target: { value: "Paris" } });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(300);
        });
        fireEvent.mouseDown(screen.getByRole("option", { name: "Paris, France" }));
        await act(async () => {
          await vi.runOnlyPendingTimersAsync();
        });

        expect(screen.getByRole("button", { name: "Alt paris-pic" })).toBeInTheDocument();
        expect(screen.queryByTitle("Map view")).not.toBeInTheDocument();
        expect(toast.error).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not render image grid when no active location is set", () => {
      render(<CoverImagePickerSearchTab {...defaultProps} />);

      expect(screen.queryByTestId("cover-search-grid")).not.toBeInTheDocument();
    });

    it("renders image grid when active location is set", async () => {
      mockSearchCoverImages.mockResolvedValue([makeImage("test")]);

      render(<CoverImagePickerSearchTab {...defaultProps} destinationName="Paris" />);

      await waitFor(() => {
        expect(screen.getByTestId("cover-search-grid")).toBeInTheDocument();
      });
    });
  });
});
