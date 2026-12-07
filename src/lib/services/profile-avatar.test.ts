// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const selectForUpdate = vi.fn();
  const updateWhere = vi.fn();
  const updateSet = vi.fn<(values: { image: string | null }) => { where: typeof updateWhere }>(() => ({
    where: updateWhere,
  }));
  const update = vi.fn(() => ({ set: updateSet }));
  const execute = vi.fn();
  const tx = {
    execute,
    select: () => ({ from: () => ({ where: () => ({ limit: () => ({ for: selectForUpdate }) }) }) }),
    update,
  };
  return {
    selectForUpdate,
    updateWhere,
    updateSet,
    update,
    execute,
    tx,
    transaction: vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx)),
    put: vi.fn(),
    revalidatePath: vi.fn(),
    processAvatarImage: vi.fn(),
    queue: vi.fn(),
    remove: vi.fn(),
    discard: vi.fn(),
  };
});

vi.mock("@/db", () => ({ db: { transaction: mocks.transaction } }));
vi.mock("@/db/schema", () => ({ users: { id: "users.id", image: "users.image" } }));
vi.mock("drizzle-orm", () => ({ eq: vi.fn((_column: unknown, value: unknown) => ["eq", value]), sql: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/storage/storage-adapter", () => ({ getStorageAdapter: () => ({ put: mocks.put }) }));
vi.mock("@/lib/file-cleanup", () => ({
  queueFileDeletions: mocks.queue,
  removeQueuedFiles: mocks.remove,
  discardStoredFile: mocks.discard,
}));
vi.mock("@/lib/avatar-image", async () => {
  const actual = await vi.importActual<typeof import("@/lib/avatar-image")>("@/lib/avatar-image");
  return { ...actual, processAvatarImage: mocks.processAvatarImage };
});

import { AvatarImageError } from "@/lib/avatar-image";
import { RateLimitError, RATE_LIMITS, resetRateLimits } from "@/lib/rate-limit";
import { runWithRequestDeadline } from "@/lib/request-deadline";
import { RequestDeadlineError } from "@/lib/services/request-deadline-error";
import { UploadInvalidError, UploadTooLargeError } from "@/lib/upload-policy";
import { removeAvatar, uploadAvatar } from "./profile-avatar";

const actor = { userId: "user-1" };
const OLD_URL = "/api/storage/user-avatars/user-1/old.webp";
const NEW_URL = "/api/storage/user-avatars/user-1/new.webp";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function pngFile(size?: number): File {
  const file = new File([new Uint8Array(PNG_SIGNATURE)], "me.png", { type: "image/png" });
  if (size !== undefined) Object.defineProperty(file, "size", { value: size });
  return file;
}

beforeEach(() => {
  vi.resetAllMocks();
  resetRateLimits();
  mocks.transaction.mockImplementation(async (callback) => callback(mocks.tx));
  mocks.updateSet.mockImplementation(() => ({ where: mocks.updateWhere }));
  mocks.selectForUpdate.mockResolvedValue([{ image: null }]);
  mocks.updateWhere.mockResolvedValue(undefined);
  mocks.put.mockResolvedValue(NEW_URL);
  mocks.processAvatarImage.mockResolvedValue(Buffer.from("webp-bytes"));
  mocks.queue.mockImplementation(async (_transaction: unknown, urls: string[]) =>
    urls.map((url) => ({ id: `queue-${url}`, url }))
  );
});

describe("uploadAvatar", () => {
  it("re-encodes, stores under the caller's avatar prefix, saves the URL and revalidates", async () => {
    await expect(uploadAvatar(actor, {}, pngFile())).resolves.toEqual({ image: NEW_URL });

    expect(mocks.processAvatarImage).toHaveBeenCalledWith(expect.any(Buffer));
    const [storageName, stored] = mocks.put.mock.calls[0] as [string, File];
    expect(storageName).toMatch(/^user-avatars\/user-1\/[0-9a-f-]+\.webp$/);
    expect(stored.type).toBe("image/webp");
    expect(Buffer.from(await stored.arrayBuffer()).toString()).toBe("webp-bytes");
    expect(mocks.updateSet).toHaveBeenCalledWith({ image: NEW_URL });
    expect(mocks.updateWhere).toHaveBeenCalledWith(["eq", "user-1"]);
    expect(mocks.selectForUpdate).toHaveBeenCalledWith("update");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
    expect(mocks.queue).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("queues the old file inside the swap transaction and removes it after the commit", async () => {
    mocks.selectForUpdate.mockResolvedValue([{ image: OLD_URL }]);

    await uploadAvatar(actor, {}, pngFile());

    expect(mocks.queue).toHaveBeenCalledWith(mocks.tx, [OLD_URL]);
    expect(mocks.remove).toHaveBeenCalledWith([{ id: `queue-${OLD_URL}`, url: OLD_URL }]);
    expect(mocks.queue.mock.invocationCallOrder[0]).toBeLessThan(mocks.remove.mock.invocationCallOrder[0]);
    expect(mocks.transaction.mock.invocationCallOrder[0]).toBeLessThan(mocks.remove.mock.invocationCallOrder[0]);
  });

  it("rejects extra body fields", async () => {
    await expect(uploadAvatar(actor, { extra: "x" }, pngFile())).rejects.toThrow();
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it("rejects a wrong type with UploadInvalidError before decoding or storing", async () => {
    await expect(uploadAvatar(actor, {}, new File(["x"], "me.gif", { type: "image/gif" }))).rejects.toBeInstanceOf(
      UploadInvalidError
    );
    expect(mocks.processAvatarImage).not.toHaveBeenCalled();
    expect(mocks.put).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects an oversize file with UploadTooLargeError", async () => {
    await expect(uploadAvatar(actor, {}, pngFile(5 * 1024 * 1024 + 1))).rejects.toBeInstanceOf(UploadTooLargeError);
    expect(mocks.put).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("rejects bytes that do not match the declared type", async () => {
    const fake = new File(["not a png at all"], "me.png", { type: "image/png" });
    await expect(uploadAvatar(actor, {}, fake)).rejects.toBeInstanceOf(UploadInvalidError);
    expect(mocks.processAvatarImage).not.toHaveBeenCalled();
    expect(mocks.put).not.toHaveBeenCalled();
  });

  it("maps an undecodable image to UploadInvalidError and stores nothing", async () => {
    mocks.processAvatarImage.mockRejectedValue(new AvatarImageError());

    await expect(uploadAvatar(actor, {}, pngFile())).rejects.toMatchObject({
      name: "UploadInvalidError",
      message: "Couldn't read that image",
    });
    expect(mocks.put).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("propagates unexpected processing errors", async () => {
    mocks.processAvatarImage.mockRejectedValue(new Error("sharp crashed"));
    await expect(uploadAvatar(actor, {}, pngFile())).rejects.toThrow("sharp crashed");
  });

  it("answers with RateLimitError after the budget is spent, before decoding", async () => {
    const { max } = RATE_LIMITS.avatarUpload;
    for (let call = 0; call < max; call += 1) await uploadAvatar(actor, {}, pngFile());

    await expect(uploadAvatar(actor, {}, pngFile())).rejects.toBeInstanceOf(RateLimitError);
    expect(mocks.processAvatarImage).toHaveBeenCalledTimes(max);
    expect(mocks.put).toHaveBeenCalledTimes(max);
    expect(mocks.transaction).toHaveBeenCalledTimes(max);
    expect(mocks.queue).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("does not spend budget on a file that fails validation", async () => {
    const bad = () => new File(["x"], "me.gif", { type: "image/gif" });
    for (let call = 0; call < RATE_LIMITS.avatarUpload.max + 5; call += 1)
      await uploadAvatar(actor, {}, bad()).catch(() => undefined);

    await expect(uploadAvatar(actor, {}, pngFile())).resolves.toEqual({ image: NEW_URL });
  });

  it("does not spend budget on bytes that do not match the declared type", async () => {
    const mismatched = () => new File(["not a png at all"], "me.png", { type: "image/png" });
    for (let call = 0; call < RATE_LIMITS.avatarUpload.max + 5; call += 1)
      await uploadAvatar(actor, {}, mismatched()).catch(() => undefined);

    await expect(uploadAvatar(actor, {}, pngFile())).resolves.toEqual({ image: NEW_URL });
  });

  it("spends budget on an image that fails to decode", async () => {
    const { max } = RATE_LIMITS.avatarUpload;
    mocks.processAvatarImage.mockRejectedValue(new AvatarImageError());
    for (let call = 0; call < max; call += 1)
      await expect(uploadAvatar(actor, {}, pngFile())).rejects.toBeInstanceOf(UploadInvalidError);

    await expect(uploadAvatar(actor, {}, pngFile())).rejects.toBeInstanceOf(RateLimitError);
    expect(mocks.processAvatarImage).toHaveBeenCalledTimes(max);
  });

  it("discards the new file and rethrows when the DB write fails, removing no old file", async () => {
    mocks.selectForUpdate.mockResolvedValue([{ image: OLD_URL }]);
    mocks.updateWhere.mockRejectedValue(new Error("db down"));

    await expect(uploadAvatar(actor, {}, pngFile())).rejects.toThrow("db down");

    expect(mocks.discard).toHaveBeenCalledWith(NEW_URL);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("touches the DB not at all when the storage write fails", async () => {
    mocks.put.mockRejectedValue(new Error("disk full"));

    await expect(uploadAvatar(actor, {}, pngFile())).rejects.toThrow("disk full");

    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.discard).not.toHaveBeenCalled();
  });
});

describe("removeAvatar", () => {
  beforeEach(() => {
    mocks.selectForUpdate.mockResolvedValue([{ image: OLD_URL }]);
  });

  it("clears the image, queues the old file in the transaction, removes it after, and revalidates", async () => {
    await expect(removeAvatar(actor, {})).resolves.toEqual({ image: null });

    expect(mocks.updateSet).toHaveBeenCalledWith({ image: null });
    expect(mocks.updateWhere).toHaveBeenCalledWith(["eq", "user-1"]);
    expect(mocks.queue).toHaveBeenCalledWith(mocks.tx, [OLD_URL]);
    expect(mocks.remove).toHaveBeenCalledWith([{ id: `queue-${OLD_URL}`, url: OLD_URL }]);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("queues nothing when there is no avatar or no user row", async () => {
    mocks.selectForUpdate.mockResolvedValue([{ image: null }]);
    await expect(removeAvatar(actor, {})).resolves.toEqual({ image: null });
    mocks.selectForUpdate.mockResolvedValue([]);
    await expect(removeAvatar(actor, {})).resolves.toEqual({ image: null });
    expect(mocks.queue).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("keeps the file when the DB write fails", async () => {
    mocks.updateWhere.mockRejectedValue(new Error("db down"));
    await expect(removeAvatar(actor, {})).rejects.toThrow("db down");
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("rejects a non-empty body", async () => {
    await expect(removeAvatar(actor, { extra: 1 })).rejects.toThrow();
  });
});

describe("request deadline", () => {
  it("writes nothing and discards the new file when an upload's deadline has passed", async () => {
    await expect(runWithRequestDeadline(0, () => uploadAvatar(actor, {}, pngFile()))).rejects.toBeInstanceOf(
      RequestDeadlineError
    );

    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.discard).toHaveBeenCalledWith(NEW_URL);
  });

  it("keeps the old file when a removal's deadline has passed", async () => {
    await expect(runWithRequestDeadline(0, () => removeAvatar(actor, {}))).rejects.toBeInstanceOf(RequestDeadlineError);

    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("caps the swap's statements when there is time left", async () => {
    await runWithRequestDeadline(60_000, () => removeAvatar(actor, {}));

    expect(mocks.execute.mock.invocationCallOrder[0]).toBeLessThan(mocks.selectForUpdate.mock.invocationCallOrder[0]);
  });
});
