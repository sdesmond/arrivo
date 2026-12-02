import { expect, type APIResponse, type Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { userCompanions, userLoyaltyNumbers, userWishlistDestinations, users } from "../../../src/db/schema";
import { decryptField, isEncryptedField } from "../../../src/lib/field-encryption";
import { apiClient, markAnonymousApiRole } from "../anonymous-api";
import { withE2EDb } from "../e2e-db";
import { Given, Then, When } from "../fixtures";

interface ProfileApiState {
  userId: string;
  username: string;
  name: string;
  otherUsername?: string;
  responses: APIResponse[];
  foreignRows?: Awaited<ReturnType<typeof readForeignRows>>;
  lastAvatar?: { url: string; body: Buffer };
  documentCompanionId?: string;
}
const states = new WeakMap<Page, ProfileApiState>();
function state(page: Page): ProfileApiState {
  const current = states.get(page);
  if (!current) throw new Error("Profile API state missing");
  return current;
}
function writeHeaders(page: Page, key?: string) {
  return {
    "x-arrivo-client": "web",
    "content-type": "application/json",
    origin: new URL(page.url()).origin,
    ...(key ? { "Idempotency-Key": key } : {}),
  };
}
async function patchProfile(page: Page, data: Record<string, unknown>, key?: string): Promise<void> {
  const response = await (await apiClient(page)).patch("/api/v1/me", { headers: writeHeaders(page, key), data });
  state(page).responses.push(response);
}
async function storedUser(userId: string) {
  const [row] = await withE2EDb((database) =>
    database.select({ name: users.name, username: users.username }).from(users).where(eq(users.id, userId))
  );
  return row;
}

Given(
  "a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API",
  async ({ page, scenario }) => {
    // Inserted out of order so a position sort, not insertion order, produces the expected list.
    const user = await scenario.ensureCurrentUser({
      loyaltyNumbers: [
        { programName: "Second Air", memberNumber: "S-2", position: 1 },
        { programName: "First Air", memberNumber: "F-1", position: 0 },
      ],
      companions: [
        { name: "Second Companion", age: 40, position: 1 },
        { name: "First Companion", age: 30, position: 0 },
      ],
    });
    await withE2EDb((database) =>
      database.insert(userWishlistDestinations).values([
        { userId: user.id, name: "Second Place", position: 1 },
        { userId: user.id, name: "First Place", position: 0 },
      ])
    );
    await scenario.signIn(page);
    await page.goto("/profile");
    states.set(page, { userId: user.id, username: user.username, name: user.name, responses: [] });
  }
);

Given("I am signed out for the profile API", async ({ page }) => {
  await markAnonymousApiRole(page);
});

Given("a different user exists for the profile API", async ({ page, scenario }) => {
  const other = await scenario.materialize({ user: { setCurrent: false } });
  state(page).otherUsername = other.user!.username;
});

When("I read my profile through the API", async ({ page }) => {
  const response = await (
    await apiClient(page)
  ).get("/api/v1/me", { headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin } });
  state(page).responses.push(response);
});

When("I patch my profile through the API with an unknown key and a new name", async ({ page }) => {
  await patchProfile(page, { name: "Should Not Save", role: "admin" });
});

When("I patch my username to the different user's username through the API", async ({ page }) => {
  await patchProfile(page, { username: state(page).otherUsername });
});

When("I patch my name through the API twice with the same key and the name changes in between", async ({ page }) => {
  const current = state(page);
  const key = randomUUID();
  await patchProfile(page, { name: "First Write" }, key);
  await withE2EDb((database) =>
    database.update(users).set({ name: "Changed Between" }).where(eq(users.id, current.userId))
  );
  await patchProfile(page, { name: "First Write" }, key);
});

Then("the profile API answered {int}", async ({ page }, status: number) => {
  expect(state(page).responses.at(-1)!.status()).toBe(status);
});

Then("the profile API answered {int} with code {string}", async ({ page }, status: number, code: string) => {
  const response = state(page).responses.at(-1)!;
  expect(response.status()).toBe(status);
  expect((await response.json()).error.code).toBe(code);
});

Then("the profile has no credential fields", async ({ page }) => {
  const body = await state(page).responses.at(-1)!.json();
  for (const forbidden of ["passwordHash", "totpSecret", "totpPendingSecret", "recoveryCodes", "role"]) {
    expect(body).not.toHaveProperty(forbidden);
  }
  expect(body.username).toBe(state(page).username);
});

Then("the profile lists loyalty numbers, wishlist destinations and companions in position order", async ({ page }) => {
  const body = await state(page).responses.at(-1)!.json();
  expect(body.loyaltyNumbers.map((item: { programName: string }) => item.programName)).toEqual([
    "First Air",
    "Second Air",
  ]);
  expect(body.wishlistDestinations.map((item: { name: string }) => item.name)).toEqual(["First Place", "Second Place"]);
  expect(body.companions.map((item: { name: string }) => item.name)).toEqual(["First Companion", "Second Companion"]);
});

Then("my stored name is unchanged", async ({ page }) => {
  const current = state(page);
  expect((await storedUser(current.userId)).name).toBe(current.name);
});

Then("my stored username is unchanged", async ({ page }) => {
  const current = state(page);
  expect((await storedUser(current.userId)).username).toBe(current.username);
});

Then("both profile API answers are the same 200 response", async ({ page }) => {
  const [first, second] = state(page).responses;
  expect(first.status()).toBe(200);
  expect(second.status()).toBe(200);
  expect(await second.json()).toEqual(await first.json());
  expect(await first.json()).toMatchObject({ name: "First Write" });
});

Then("my stored name is the change made between the two requests", async ({ page }) => {
  expect((await storedUser(state(page).userId)).name).toBe("Changed Between");
});

Then(
  "the {string} browser's profile API answers {int} with code {string}",
  async ({ policyApp }, label: string, status: number, code: string) => {
    const page = policyApp.browser(label);
    const response = await page.request.get("/api/v1/me", {
      headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(status);
    expect((await response.json()).error.code).toBe(code);
  }
);

async function readForeignRows(ids: { loyalty: string; wishlist: string; companion: string }) {
  return withE2EDb(async (database) => {
    const [loyalty] = await database.select().from(userLoyaltyNumbers).where(eq(userLoyaltyNumbers.id, ids.loyalty));
    const [wishlist] = await database
      .select()
      .from(userWishlistDestinations)
      .where(eq(userWishlistDestinations.id, ids.wishlist));
    const [companion] = await database.select().from(userCompanions).where(eq(userCompanions.id, ids.companion));
    return { loyalty, wishlist, companion };
  });
}

Given("another user owns a loyalty number, wishlist destination and companion", async ({ page, scenario }) => {
  const { user } = await scenario.materialize({
    user: {
      setCurrent: false,
      overrides: {
        loyaltyNumbers: [{ programName: "Foreign Air", memberNumber: "F-123", position: 0 }],
        companions: [{ name: "Foreign Companion", age: 37, position: 0 }],
      },
    },
  });
  const userId = user!.id;
  state(page).foreignRows = await withE2EDb(async (database) => {
    const [loyalty] = await database.select().from(userLoyaltyNumbers).where(eq(userLoyaltyNumbers.userId, userId));
    const [wishlist] = await database
      .insert(userWishlistDestinations)
      .values({ userId, name: "Foreign Destination", position: 0 })
      .returning();
    const [companion] = await database.select().from(userCompanions).where(eq(userCompanions.userId, userId));
    return { loyalty, wishlist, companion };
  });
});

When("I attempt to edit the foreign companion and delete the foreign collection entries", async ({ page }) => {
  const current = state(page);
  const { loyalty, wishlist, companion } = current.foreignRows!;
  const client = await apiClient(page);
  current.responses.push(
    await client.patch(`/api/v1/me/companions/${companion.id}`, {
      headers: writeHeaders(page),
      data: { name: "Changed by stranger", age: 38 },
    })
  );
  const [afterPatch] = await withE2EDb((database) =>
    database.select().from(userCompanions).where(eq(userCompanions.id, companion.id))
  );
  expect(afterPatch, "Foreign companion row immediately after PATCH").toEqual(companion);
  for (const path of [
    `/api/v1/me/loyalty-numbers/${loyalty.id}`,
    `/api/v1/me/wishlist/${wishlist.id}`,
    `/api/v1/me/companions/${companion.id}`,
  ]) {
    current.responses.push(await client.delete(path, { headers: writeHeaders(page), data: {} }));
  }
});

Then("the foreign companion edit answers 404 and the deletions answer 204", async ({ page }) => {
  expect(state(page).responses.map((response) => response.status())).toEqual([404, 204, 204, 204]);
});

Then("the foreign collection rows retain their values and owners", async ({ page }) => {
  const before = state(page).foreignRows!;
  const after = await readForeignRows({
    loyalty: before.loyalty.id,
    wishlist: before.wishlist.id,
    companion: before.companion.id,
  });
  expect(after.loyalty, "Foreign loyalty row after deletion").toEqual(before.loyalty);
  expect(after.wishlist, "Foreign wishlist row after deletion").toEqual(before.wishlist);
  expect(after.companion, "Foreign companion row after edit and deletion").toEqual(before.companion);
});

// A valid 1x1 PNG so the quota is exercised after validation.
const avatarPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64"
);

async function uploadAvatar(page: Page, file = { name: "avatar.png", mimeType: "image/png", buffer: avatarPng }) {
  const response = await (
    await apiClient(page)
  ).put("/api/v1/me/avatar", {
    headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
    multipart: { file },
  });
  state(page).responses.push(response);
  return response;
}

async function saveAvatar(page: Page) {
  const response = await uploadAvatar(page);
  expect(response.status()).toBe(200);
  const { image } = await response.json();
  expect(image).toMatch(/^\/api\/storage\/user-avatars\//);
  return image as string;
}

async function readAvatar(page: Page, url: string) {
  const image = await page.request.get(url);
  expect(image.status()).toBe(200);
  expect(image.headers()["content-type"]).toContain("image/webp");
  return image.body();
}

async function saveAvatarBaseline(page: Page) {
  const url = await saveAvatar(page);
  state(page).lastAvatar = { url, body: await readAvatar(page, url) };
}

When("I upload a valid avatar through the profile API", async ({ page }) => saveAvatarBaseline(page));

When("I attempt to upload an oversized avatar through the profile API", async ({ page }) => {
  const oversized = Buffer.alloc(5 * 1024 * 1024 + 1);
  avatarPng.copy(oversized);
  await uploadAvatar(page, { name: "oversized.png", mimeType: "image/png", buffer: oversized });
});

When("I attempt to upload an unsupported avatar through the profile API", async ({ page }) => {
  await uploadAvatar(page, { name: "avatar.txt", mimeType: "text/plain", buffer: Buffer.from("Synthetic text file") });
});

When("I fill the avatar upload quota with valid photos", async ({ page }) => {
  for (let attempt = 1; attempt < 10; attempt++) await saveAvatar(page);
  await saveAvatarBaseline(page);
});

When("I attempt another valid avatar upload through the profile API", async ({ page }) => {
  await uploadAvatar(page);
});

Then("the response includes a positive Retry-After", async ({ page }) => {
  const retryAfter = state(page).responses.at(-1)!.headers()["retry-after"];
  expect(retryAfter).toMatch(/^\d+$/);
  expect(Number(retryAfter)).toBeGreaterThan(0);
});

Then("my last successful avatar is still current", async ({ page }) => {
  const current = state(page);
  const response = await (
    await apiClient(page)
  ).get("/api/v1/me", {
    headers: { "x-arrivo-client": "web", origin: new URL(page.url()).origin },
  });
  expect(response.status()).toBe(200);
  const { url, body } = current.lastAvatar!;
  expect((await response.json()).image, "Current avatar URL after rejected upload").toBe(url);
  expect(await readAvatar(page, url), "Avatar bytes at the same URL after rejected upload").toEqual(body);
});

const userDocuments = { passportNumber: "SYNTH-OWNER", knownTravelerNumber: "900000011" };
const companionDocuments = { passportNumber: "SYNTH-COMPANION", knownTravelerNumber: "900000022" };

When("I save synthetic user and companion travel document numbers through the profile API", async ({ page }) => {
  await patchProfile(page, userDocuments);
  expect(state(page).responses.at(-1)!.status()).toBe(200);
  const id = randomUUID();
  const response = await (
    await apiClient(page)
  ).post("/api/v1/me/companions", {
    headers: writeHeaders(page),
    data: { id, name: "Document Companion", ...companionDocuments },
  });
  expect(response.status()).toBe(200);
  state(page).documentCompanionId = id;
});

Then(
  "the stored user and companion document numbers are ciphertext that decrypts to the original values",
  async ({ page }) => {
    const current = state(page);
    const [user] = await withE2EDb((database) => database.select().from(users).where(eq(users.id, current.userId)));
    const [companion] = await withE2EDb((database) =>
      database.select().from(userCompanions).where(eq(userCompanions.id, current.documentCompanionId!))
    );
    expect(companion.userId).toBe(current.userId);
    for (const [entity, row, originals] of [
      ["User", user, userDocuments],
      ["Companion", companion, companionDocuments],
    ] as const) {
      for (const field of ["passportNumber", "knownTravelerNumber"] as const) {
        expect(isEncryptedField(row[field] ?? ""), `${entity} ${field} must be encrypted`).toBe(true);
        expect(decryptField(row[field]!)).toBe(originals[field]);
      }
    }
  }
);

Then("my profile and companion include the original document numbers", async ({ page }) => {
  const current = state(page);
  const response = current.responses.at(-1)!;
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toMatchObject(userDocuments);
  expect(body.companions).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: current.documentCompanionId, ...companionDocuments })])
  );
});
