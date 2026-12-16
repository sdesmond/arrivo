import { afterEach, expect, it, vi } from "vitest";
import { api, ApiClientError, REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS } from "./client";
import { uploadTripDocument } from "./contract/documents";
import { deleteChecklist, updateChecklistItem } from "./contract/checklists";
import { acceptInvitation } from "./contract/sharing";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("sends an explicitly supplied idempotency key on JSON writes", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ status: "accepted", tripId }));
  vi.stubGlobal("fetch", fetch);
  await api(acceptInvitation, { params: { invitationId: "invite" }, body: {}, idempotencyKey: "key" });
  expect(fetch.mock.calls[0][1].headers).toMatchObject({ "Idempotency-Key": "key" });
});
it("omits idempotency keys on GET and multipart requests", async () => {
  const { searchCoverImages } = await import("./contract/cover-images");
  const fetch = vi.fn().mockImplementation(async () => Response.json({}));
  vi.stubGlobal("fetch", fetch);
  await api(searchCoverImages, { params: {}, body: { query: "Paris" }, idempotencyKey: "key" });
  await api(uploadTripDocument, { params: { tripId }, body: {}, file: pdf(), idempotencyKey: "key" });
  expect(fetch.mock.calls.map((call) => call[1].headers)).toEqual([
    { "X-Arrivo-Client": "web" },
    { "X-Arrivo-Client": "web" },
  ]);
});
it("sends typed absolute JSON with cookie credentials and client header", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ id: "item", isChecked: false }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    api(updateChecklistItem, { params: { itemId: "item /?" }, body: { isChecked: false } })
  ).resolves.toMatchObject({ isChecked: false });
  expect(fetch).toHaveBeenCalledWith(
    "/api/v1/checklist-items/item%20%2F%3F",
    expect.objectContaining({
      method: "PATCH",
      credentials: "same-origin",
      body: '{"isChecked":false}',
      headers: { "Content-Type": "application/json", "X-Arrivo-Client": "web" },
    })
  );
});
it("preserves status, field errors, and required role", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json(
        {
          error: {
            code: "validation_failed",
            message: "Invalid",
            fields: { isChecked: ["Required"] },
            requiredRole: "editor",
          },
        },
        { status: 422 }
      )
    )
  );
  await expect(
    api(updateChecklistItem, { params: { itemId: "item" }, body: { isChecked: true } })
  ).rejects.toMatchObject({
    status: 422,
    code: "validation_failed",
    fields: { isChecked: ["Required"] },
    requiredRole: "editor",
  });
});
it("preserves the confirmation payload of a confirmation_required failure", async () => {
  const confirmation = { removedDates: ["2026-08-02"], events: [], noteCount: 0 };
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: { code: "confirmation_required", message: "Confirm", confirmation } }, { status: 409 })
      )
  );
  await expect(
    api(updateChecklistItem, { params: { itemId: "item" }, body: { isChecked: true } })
  ).rejects.toMatchObject({ status: 409, code: "confirmation_required", confirmation });
});
it("preserves the password policy of a refused password", async () => {
  const policy = { minLength: 12, maxLength: 20 };
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: { code: "validation_failed", message: "Too short.", policy } }, { status: 422 })
      )
  );
  await expect(
    api(updateChecklistItem, { params: { itemId: "item" }, body: { isChecked: true } })
  ).rejects.toMatchObject({ status: 422, code: "validation_failed", policy });
});
it("normalizes network and non-JSON failures", async () => {
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error("secret socket"))
    .mockResolvedValueOnce(new Response("gateway", { status: 502 }));
  vi.stubGlobal("fetch", fetch);
  for (let attempt = 0; attempt < 2; attempt += 1)
    await expect(
      api(updateChecklistItem, { params: { itemId: "item" }, body: { isChecked: true } })
    ).rejects.toBeInstanceOf(ApiClientError);
});

it.each([null, true, 42, "gateway", [], { error: null }, { error: "gateway" }])(
  "normalizes malformed JSON error envelope %j",
  async (envelope) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(envelope, { status: 502 })));
    await expect(
      api(updateChecklistItem, { params: { itemId: "item" }, body: { isChecked: true } })
    ).rejects.toMatchObject({
      name: "ApiClientError",
      status: 502,
      code: "server_error",
      message: "Could not save changes. Try again.",
    });
  }
);

const checklistId = "11111111-1111-4111-8111-111111111111";
const tripId = "22222222-2222-4222-8222-222222222222";

it("resolves null for a declared 204 without parsing the empty body", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  await expect(api(deleteChecklist, { params: { checklistId }, body: { tripId } })).resolves.toBeNull();
  expect(fetch).toHaveBeenCalledWith(
    `/api/v1/checklists/${checklistId}`,
    expect.objectContaining({ method: "DELETE", body: JSON.stringify({ tripId }) })
  );
});

it("fails an unexpected 204 for a JSON contract", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  await expect(
    api(updateChecklistItem, { params: { itemId: "item" }, body: { isChecked: true } })
  ).rejects.toMatchObject({ name: "ApiClientError", status: 204, code: "server_error" });
});

it("keeps JSON error handling for a declared 204 endpoint", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ error: { code: "not_found", message: "Gone" } }, { status: 404 }))
  );
  await expect(api(deleteChecklist, { params: { checklistId }, body: { tripId } })).rejects.toMatchObject({
    status: 404,
    code: "not_found",
    message: "Gone",
  });
});

const timeoutFailure = {
  name: "ApiClientError",
  status: 0,
  code: "timeout",
  message: "The request timed out. Try again.",
};
const patchInput = { params: { itemId: "item" }, body: { isChecked: true } };
/** A fetch that never settles on its own and rejects like the platform when its signal aborts. */
function hangingFetch() {
  return vi.fn(
    (_path: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })
  );
}

it("fails a request that never answers with a timeout and aborts it", async () => {
  vi.useFakeTimers();
  const fetch = hangingFetch();
  vi.stubGlobal("fetch", fetch);
  const failure = expect(api(updateChecklistItem, patchInput)).rejects.toMatchObject(timeoutFailure);
  await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await failure;
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(true);
});

it("fails a success body that stalls after the headers with a timeout", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_path: string, init: RequestInit) => ({
      ok: true,
      status: 200,
      json: () =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    }))
  );
  const failure = expect(api(updateChecklistItem, patchInput)).rejects.toMatchObject(timeoutFailure);
  await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
  await failure;
});

it("fails an error body that stalls after the headers with a timeout", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_path: string, init: RequestInit) => ({
      ok: false,
      status: 500,
      json: () =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    }))
  );
  const failure = expect(api(updateChecklistItem, patchInput)).rejects.toMatchObject(timeoutFailure);
  await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
  await failure;
});

it("leaves no timer running after a fast response or failure", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: "item" }))
      .mockResolvedValueOnce(Response.json({ error: { code: "not_found", message: "Gone" } }, { status: 404 }))
      .mockRejectedValueOnce(new Error("offline"))
  );
  await api(updateChecklistItem, patchInput);
  await expect(api(updateChecklistItem, patchInput)).rejects.toMatchObject({ code: "not_found" });
  await expect(api(updateChecklistItem, patchInput)).rejects.toMatchObject({ code: "network_error" });
  expect(vi.getTimerCount()).toBe(0);
});

it("maps a malformed success body that is not a timeout to a server error", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not json", { status: 200 })));
  await expect(api(updateChecklistItem, patchInput)).rejects.toMatchObject({
    name: "ApiClientError",
    status: 200,
    code: "server_error",
    message: "Could not save changes. Try again.",
  });
});

const uploadInput = (file: File, id?: string) => ({ params: { tripId }, body: id ? { id } : {}, file });
const pdf = () => new File(["%PDF-1.4"], "pass.pdf", { type: "application/pdf" });

it("sends a multipart body with the file and fields and no JSON content type", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ id: "doc" }));
  vi.stubGlobal("fetch", fetch);
  await api(uploadTripDocument, uploadInput(pdf(), "123e4567-e89b-12d3-a456-426614174000"));
  const [path, init] = fetch.mock.calls[0] as [string, RequestInit];
  expect(path).toBe(`/api/v1/trips/${tripId}/documents`);
  expect(init.method).toBe("POST");
  expect(init.credentials).toBe("same-origin");
  expect(init.headers).toEqual({ "X-Arrivo-Client": "web" });
  const form = init.body as FormData;
  expect(form.get("id")).toBe("123e4567-e89b-12d3-a456-426614174000");
  expect((form.get("file") as File).name).toBe("pass.pdf");
});

it("omits unset fields from the multipart body", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ id: "doc" }));
  vi.stubGlobal("fetch", fetch);
  await api(uploadTripDocument, { params: { tripId }, body: { id: undefined }, file: pdf() });
  expect([...(fetch.mock.calls[0][1].body as FormData).keys()]).toEqual(["file"]);
});

it("refuses a multipart call without a file before any request", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(api(uploadTripDocument, { params: { tripId }, body: {} })).rejects.toThrow("file");
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the error envelope for a rejected upload", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: { code: "payload_too_large", message: "File is too large." } }, { status: 413 })
      )
  );
  await expect(api(uploadTripDocument, uploadInput(pdf()))).rejects.toMatchObject({
    status: 413,
    code: "payload_too_large",
  });
});

it("gives an upload the longer timeout and honours a per-request one", async () => {
  vi.useFakeTimers();
  const fetch = hangingFetch();
  vi.stubGlobal("fetch", fetch);
  const upload = expect(api(uploadTripDocument, uploadInput(pdf()))).rejects.toMatchObject(timeoutFailure);
  await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 1);
  expect(fetch.mock.calls[0][1].signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS - REQUEST_TIMEOUT_MS);
  await upload;
  const short = expect(api(uploadTripDocument, { ...uploadInput(pdf()), timeoutMs: 1000 })).rejects.toMatchObject(
    timeoutFailure
  );
  await vi.advanceTimersByTimeAsync(1000);
  await short;
  const json = expect(api(updateChecklistItem, { ...patchInput, timeoutMs: 5000 })).rejects.toMatchObject(
    timeoutFailure
  );
  await vi.advanceTimersByTimeAsync(5000);
  await json;
});

it("encodes GET fields without body or content type", async () => {
  const { searchCoverImages } = await import("./contract/cover-images");
  const fetch = vi.fn().mockResolvedValue(Response.json({ images: [] }));
  vi.stubGlobal("fetch", fetch);
  await api(searchCoverImages, { params: {}, body: { query: "Paris & Rome", page: 2, perPage: undefined } });
  expect(fetch).toHaveBeenCalledWith(
    "/api/v1/cover-images?query=Paris+%26+Rome&page=2",
    expect.objectContaining({ method: "GET", headers: { "X-Arrivo-Client": "web" } })
  );
  expect(fetch.mock.calls[0][1]).not.toHaveProperty("body");
});

it("keeps timeout and error mapping on GET", async () => {
  const { searchCoverImages } = await import("./contract/cover-images");
  const input = { params: {}, body: { query: "Paris" } };
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ error: { code: "forbidden", message: "Denied" } }, { status: 403 }))
  );
  await expect(api(searchCoverImages, input)).rejects.toMatchObject({ status: 403, code: "forbidden" });
  vi.useFakeTimers();
  vi.stubGlobal("fetch", hangingFetch());
  const pending = expect(api(searchCoverImages, { ...input, timeoutMs: 10 })).rejects.toMatchObject(timeoutFailure);
  await vi.advanceTimersByTimeAsync(10);
  await pending;
});

it("resolves null on 204 and the JSON body otherwise for a null-when-empty endpoint", async () => {
  const optIn = { ...updateChecklistItem, noContentWhenNull: true as const };
  const input = { params: { itemId: "item" }, body: { isChecked: true } };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  await expect(api(optIn, input)).resolves.toBeNull();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ signedOut: true })));
  await expect(api(optIn, input)).resolves.toEqual({ signedOut: true });
});

it("preserves a stale deletion conflict through HTTP error parsing", async () => {
  const { deleteAccount } = await import("./contract/account-security");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json({ error: { code: "conflict", message: "Trips changed.", stale: true } }, { status: 409 })
      )
  );
  await expect(api(deleteAccount, { params: {}, body: { password: "pw", choices: [] } })).rejects.toMatchObject({
    status: 409,
    stale: true,
  });
});
