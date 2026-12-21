// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getStorageAdapter, requireApiUser, requireTripRole, resolveOwningTripId, statFile } = vi.hoisted(() => ({
  statFile: vi.fn(),
  getStorageAdapter: vi.fn(),
  requireApiUser: vi.fn(),
  requireTripRole: vi.fn(),
  resolveOwningTripId: vi.fn(),
}));

vi.mock("@/lib/api/auth", () => ({ requireApiUser }));
vi.mock("@/lib/services/trip-access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/services/trip-access")>()),
  requireTripRole,
}));

vi.mock("@/lib/storage/trip-resolution", () => ({
  resolveOwningTripId,
}));

vi.mock("@/lib/storage/storage-adapter", async () => {
  const actual = await vi.importActual<typeof import("@/lib/storage/storage-adapter")>("@/lib/storage/storage-adapter");
  return {
    ...actual,
    getStorageAdapter,
  };
});

import { ApiError } from "@/lib/api/errors";
import { TripNotFoundError } from "@/lib/services/trip-access";
import { StorageNotFoundError, StorageOwnerNotFoundError } from "@/lib/storage/storage-adapter";
import { MalformedKeyError } from "@/lib/upload-policy";
import { GET } from "./route";

function makeParams(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

async function errorCode(response: Response) {
  return ((await response.json()) as { error: { code: string } }).error.code;
}

function makeStream(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3]));
      controller.close();
    },
  });
}

const FILE_STAT = { size: 10, modifiedAt: new Date(1_700_000_000_000) };
const ETAG = `"a-${(1_700_000_000_000).toString(16)}"`;
const DOCUMENT_KEY = "trip-documents/trip-1/uuid.pdf";

function requestFile(headers: Record<string, string> = {}, method = "GET", key = DOCUMENT_KEY) {
  return GET(
    new Request(`http://localhost/api/storage/${key}`, { method, headers }) as never,
    makeParams(key.split("/"))
  );
}

function fileAdapter() {
  const read = vi.fn().mockImplementation(async () => makeStream());
  getStorageAdapter.mockReturnValue({ stat: statFile, read });
  return read;
}

describe("GET /api/storage/[...path]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireApiUser.mockResolvedValue({ userId: "user-1" });
    requireTripRole.mockResolvedValue("viewer");
    resolveOwningTripId.mockResolvedValue("trip-1");
    statFile.mockResolvedValue(FILE_STAT);
  });

  it("authenticates first, resolves the trip, authorizes, and streams the file with correct headers", async () => {
    const stream = makeStream();
    const read = vi.fn().mockResolvedValue(stream);
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const response = await GET(
      new Request("http://localhost/api/storage/event-documents/event-1/uuid.jpg") as never,
      makeParams(["event-documents", "event-1", "uuid.jpg"])
    );

    expect(requireApiUser).toHaveBeenCalled();
    expect(resolveOwningTripId).toHaveBeenCalledWith("event-documents/event-1/uuid.jpg");
    expect(requireTripRole).toHaveBeenCalledWith("trip-1", "user-1", "viewer");
    expect(read).toHaveBeenCalledWith("event-documents/event-1/uuid.jpg");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    expect(response.headers.get("Content-Disposition")).toBe("inline");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Cache-Control")).toBeNull();
    expect(response.body).toBe(stream);
  });

  it("answers 401 in the error envelope, with no redirect, when there is no session", async () => {
    requireApiUser.mockRejectedValue(
      new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." })
    );

    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/uuid.pdf") as never,
      makeParams(["trip-documents", "trip-1", "uuid.pdf"])
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("location")).toBeNull();
    expect(await errorCode(response)).toBe("unauthenticated");
    expect(resolveOwningTripId).not.toHaveBeenCalled();
    expect(getStorageAdapter).not.toHaveBeenCalled();
  });

  it("answers 403 mfa_enrollment_required for a session still owing enrollment", async () => {
    requireApiUser.mockRejectedValue(
      new ApiError({ status: 403, code: "mfa_enrollment_required", message: "Complete MFA enrollment to continue." })
    );

    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/uuid.pdf") as never,
      makeParams(["trip-documents", "trip-1", "uuid.pdf"])
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("mfa_enrollment_required");
    expect(getStorageAdapter).not.toHaveBeenCalled();
  });

  it("answers 400 for a bearer token sent with a session cookie", async () => {
    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/uuid.pdf", {
        headers: { authorization: "Bearer app-token", cookie: "arrivo_session=token" },
      }) as never,
      makeParams(["trip-documents", "trip-1", "uuid.pdf"])
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("bad_request");
    expect(requireApiUser).not.toHaveBeenCalled();
    expect(getStorageAdapter).not.toHaveBeenCalled();
  });

  it("answers 404 not_found for a stranger to the trip, before reading the file", async () => {
    requireTripRole.mockRejectedValue(new TripNotFoundError());

    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/uuid.pdf") as never,
      makeParams(["trip-documents", "trip-1", "uuid.pdf"])
    );

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
    expect(getStorageAdapter).not.toHaveBeenCalled();
  });

  it("returns 404 when the key does not exist in the backing store", async () => {
    const read = vi.fn().mockRejectedValue(new StorageNotFoundError("trip-documents/trip-1/missing.pdf"));
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/missing.pdf") as never,
      makeParams(["trip-documents", "trip-1", "missing.pdf"])
    );

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
  });

  it("returns 400 for a malformed key", async () => {
    resolveOwningTripId.mockRejectedValue(new MalformedKeyError("not-a-scope/foo/bar.jpg"));

    const response = await GET(
      new Request("http://localhost/api/storage/not-a-scope/foo/bar.jpg") as never,
      makeParams(["not-a-scope", "foo", "bar.jpg"])
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("bad_request");
    expect(requireApiUser).toHaveBeenCalled();
    expect(requireTripRole).not.toHaveBeenCalled();
  });

  it("serves a user-avatar key to any signed-in user without a trip check", async () => {
    const stream = makeStream();
    const read = vi.fn().mockResolvedValue(stream);
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const response = await GET(
      new Request("http://localhost/api/storage/user-avatars/user-2/uuid.webp") as never,
      makeParams(["user-avatars", "user-2", "uuid.webp"])
    );

    expect(requireApiUser).toHaveBeenCalled();
    expect(resolveOwningTripId).not.toHaveBeenCalled();
    expect(requireTripRole).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledWith("user-avatars/user-2/uuid.webp");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/webp");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
  });

  it("denies a user-avatar key when there is no session", async () => {
    requireApiUser.mockRejectedValue(
      new ApiError({ status: 401, code: "unauthenticated", message: "Sign in to continue." })
    );

    const response = await GET(
      new Request("http://localhost/api/storage/user-avatars/user-2/uuid.webp") as never,
      makeParams(["user-avatars", "user-2", "uuid.webp"])
    );

    expect(response.status).toBe(401);
    expect(getStorageAdapter).not.toHaveBeenCalled();
  });

  it("returns 400 for a malformed user-avatar key", async () => {
    const response = await GET(
      new Request("http://localhost/api/storage/user-avatars/a/b/uuid.webp") as never,
      makeParams(["user-avatars", "a", "b", "uuid.webp"])
    );

    expect(response.status).toBe(400);
    expect(getStorageAdapter).not.toHaveBeenCalled();
  });

  it("returns 404 when a user-avatar file is missing", async () => {
    const read = vi.fn().mockRejectedValue(new StorageNotFoundError("user-avatars/user-2/gone.webp"));
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const response = await GET(
      new Request("http://localhost/api/storage/user-avatars/user-2/gone.webp") as never,
      makeParams(["user-avatars", "user-2", "gone.webp"])
    );

    expect(response.status).toBe(404);
  });

  it("returns 404 when the event or reservation behind the key is gone and nothing keeps the file reachable", async () => {
    resolveOwningTripId.mockRejectedValue(new StorageOwnerNotFoundError("Event not found"));
    const response = await GET(
      new Request("http://localhost/api/storage/event-documents/event-1/uuid.jpg") as never,
      makeParams(["event-documents", "event-1", "uuid.jpg"])
    );

    expect(response.status).toBe(404);
    expect(await errorCode(response)).toBe("not_found");
    expect(getStorageAdapter).not.toHaveBeenCalled();
  });

  it("returns 404 for an owner-not-found error from another module instance", async () => {
    const foreign = new Error("Reservation not found.");
    foreign.name = "StorageOwnerNotFoundError";
    resolveOwningTripId.mockRejectedValue(foreign);
    const response = await GET(
      new Request("http://localhost/api/storage/reservation-documents/r-1/uuid.pdf") as never,
      makeParams(["reservation-documents", "r-1", "uuid.pdf"])
    );

    expect(response.status).toBe(404);
  });

  it("answers unexpected resolver errors 500 server_error in the envelope", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    resolveOwningTripId.mockRejectedValue(new Error("Event not found"));

    const response = await GET(
      new Request("http://localhost/api/storage/event-documents/event-1/uuid.jpg") as never,
      makeParams(["event-documents", "event-1", "uuid.jpg"])
    );

    expect(response.status).toBe(500);
    expect(await errorCode(response)).toBe("server_error");
  });

  it("returns 404 when the missing-file error comes from another module instance", async () => {
    const foreign = new Error("trip-documents/trip-1/missing.pdf");
    foreign.name = "StorageNotFoundError";
    const read = vi.fn().mockRejectedValue(foreign);
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/missing.pdf") as never,
      makeParams(["trip-documents", "trip-1", "missing.pdf"])
    );

    expect(response.status).toBe(404);
  });

  it("returns 400 when the file extension is unsupported", async () => {
    const stream = makeStream();
    const read = vi.fn().mockResolvedValue(stream);
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/uuid.svg") as never,
      makeParams(["trip-documents", "trip-1", "uuid.svg"])
    );

    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe("bad_request");
    expect(statFile).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it("answers unexpected adapter errors 500 server_error in the envelope", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const read = vi.fn().mockRejectedValue(new Error("disk failure"));
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/uuid.jpg") as never,
      makeParams(["trip-documents", "trip-1", "uuid.jpg"])
    );

    expect(response.status).toBe(500);
    expect(await errorCode(response)).toBe("server_error");
  });

  it("returns 400 when the key has no file extension", async () => {
    const stream = makeStream();
    const read = vi.fn().mockResolvedValue(stream);
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const response = await GET(
      new Request("http://localhost/api/storage/trip-documents/trip-1/noext") as never,
      makeParams(["trip-documents", "trip-1", "noext"])
    );

    expect(response.status).toBe(400);
  });

  it("reconstructs the exact key produced by put() from route params", async () => {
    const stream = makeStream();
    const read = vi.fn().mockResolvedValue(stream);
    getStorageAdapter.mockReturnValue({ stat: statFile, read });

    const puttedKey = "reservation-documents/res-1/9b1e-uuid.pdf";
    const pathSegments = puttedKey.split("/");

    await GET(new Request("http://localhost/api/storage/" + puttedKey) as never, makeParams(pathSegments));

    expect(resolveOwningTripId).toHaveBeenCalledWith(puttedKey);
    expect(read).toHaveBeenCalledWith(puttedKey);
  });

  it("sends validators and range support on a full read", async () => {
    const read = fileAdapter();

    const response = await requestFile();

    expect(response.status).toBe(200);
    expect(response.headers.get("ETag")).toBe(ETAG);
    expect(response.headers.get("Accept-Ranges")).toBe("bytes");
    expect(response.headers.get("Content-Range")).toBeNull();
    expect(statFile).toHaveBeenCalledWith(DOCUMENT_KEY);
    expect(read).toHaveBeenCalledWith(DOCUMENT_KEY);
  });

  it.each([ETAG, `W/${ETAG}`, `"other", ${ETAG}`, "*"])(
    "answers 304 without opening the file for If-None-Match %s",
    async (ifNoneMatch) => {
      const read = fileAdapter();

      const response = await requestFile({ "if-none-match": ifNoneMatch });

      expect(response.status).toBe(304);
      expect(response.headers.get("ETag")).toBe(ETAG);
      expect(response.headers.get("Cache-Control")).toBeNull();
      expect(response.body).toBeNull();
      expect(read).not.toHaveBeenCalled();
    }
  );

  it("sends the full file when If-None-Match names another tag", async () => {
    fileAdapter();

    expect((await requestFile({ "if-none-match": '"other"' })).status).toBe(200);
  });

  it("keeps the avatar Cache-Control on 304 and 206", async () => {
    fileAdapter();
    const key = "user-avatars/user-2/uuid.webp";
    const immutable = "private, max-age=31536000, immutable";

    const revalidated = await requestFile({ "if-none-match": ETAG }, "GET", key);
    const partial = await requestFile({ range: "bytes=0-1" }, "GET", key);

    expect(revalidated.status).toBe(304);
    expect(revalidated.headers.get("Cache-Control")).toBe(immutable);
    expect(partial.status).toBe(206);
    expect(partial.headers.get("Cache-Control")).toBe(immutable);
  });

  it.each([
    ["bytes=0-3", 0, 3],
    ["bytes=4-", 4, 9],
    ["bytes=-3", 7, 9],
    ["bytes=8-500", 8, 9],
  ])("answers %s with 206 for bytes %i to %i", async (range, start, end) => {
    const read = fileAdapter();

    const response = await requestFile({ range });

    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe(`bytes ${start}-${end}/10`);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe("inline");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("ETag")).toBe(ETAG);
    expect(response.headers.get("Accept-Ranges")).toBe("bytes");
    expect(read).toHaveBeenCalledWith(DOCUMENT_KEY, { start, end });
  });

  it.each([
    ["bytes=10-", 10],
    ["bytes=-0", 10],
    ["bytes=0-", 0],
    ["bytes=-4", 0],
  ])("answers 416 to %s against %i bytes without opening the file", async (range, size) => {
    statFile.mockResolvedValue({ ...FILE_STAT, size });
    const read = fileAdapter();

    const response = await requestFile({ range });

    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe(`bytes */${size}`);
    expect(await errorCode(response)).toBe("range_not_satisfiable");
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["bytes=abc", "items=0-3", "bytes=0-1,3-4", "bytes=5-2"])("ignores the range %s", async (range) => {
    const read = fileAdapter();

    const response = await requestFile({ range });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Range")).toBeNull();
    expect(read).toHaveBeenCalledWith(DOCUMENT_KEY);
  });

  it("honors a range whose If-Range is the current ETag", async () => {
    fileAdapter();

    expect((await requestFile({ range: "bytes=0-3", "if-range": ETAG })).status).toBe(206);
  });

  it.each(['"stale"', `W/${ETAG}`, "Wed, 21 Oct 2015 07:28:00 GMT"])(
    "sends the full file when If-Range is %s",
    async (ifRange) => {
      const read = fileAdapter();

      const response = await requestFile({ range: "bytes=0-3", "if-range": ifRange });

      expect(response.status).toBe(200);
      expect(read).toHaveBeenCalledWith(DOCUMENT_KEY);
    }
  );

  it("prefers a matching If-None-Match over Range", async () => {
    const read = fileAdapter();

    const response = await requestFile({ range: "bytes=20-", "if-none-match": ETAG });

    expect(response.status).toBe(304);
    expect(read).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([{}, { range: "bytes=0-3" }])(
    "answers HEAD with the full-read headers %j and never opens the file",
    async (headers) => {
      const read = fileAdapter();

      const response = await requestFile(headers, "HEAD");

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("application/pdf");
      expect(response.headers.get("ETag")).toBe(ETAG);
      expect(response.headers.get("Accept-Ranges")).toBe("bytes");
      expect(response.body).toBeNull();
      expect(read).not.toHaveBeenCalled();
    }
  );

  it.each<Record<string, string>>([{}, { "if-none-match": "*" }, { range: "bytes=20-" }])(
    "refuses a stranger before stat with headers %j",
    async (headers) => {
      requireTripRole.mockRejectedValue(new TripNotFoundError());
      const read = fileAdapter();

      const response = await requestFile(headers);

      expect(response.status).toBe(404);
      expect(statFile).not.toHaveBeenCalled();
      expect(read).not.toHaveBeenCalled();
    }
  );

  it("returns 404 when stat finds no file", async () => {
    statFile.mockRejectedValue(new StorageNotFoundError(DOCUMENT_KEY));
    const read = fileAdapter();

    const response = await requestFile({ "if-none-match": "*" });

    expect(response.status).toBe(404);
    expect(read).not.toHaveBeenCalled();
  });
});
