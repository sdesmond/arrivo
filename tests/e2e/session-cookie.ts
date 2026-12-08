import { createHash } from "node:crypto";
import type { Page } from "@playwright/test";
import { eq } from "drizzle-orm";
import { userSessions } from "../../src/db/schema";
import { withE2EDb } from "./e2e-db";

export const DATABASE_SESSION_COOKIE = "arrivo_session";

/** Either kind of sign-in cookie: a database session, or an Auth.js one (plain, `__Secure-` or chunked). */
export function isSessionCookieName(name: string): boolean {
  return name === DATABASE_SESSION_COOKIE || name.includes("session-token");
}

/** The stored session named by the browser's database cookie, if it holds one that the database knows. */
export async function storedSession(page: Page) {
  const cookie = (await page.context().cookies()).find((candidate) => candidate.name === DATABASE_SESSION_COOKIE);
  if (!cookie) return undefined;
  const tokenHash = createHash("sha256").update(cookie.value).digest("hex");
  const [row] = await withE2EDb((database) =>
    database.select().from(userSessions).where(eq(userSessions.tokenHash, tokenHash))
  );
  return row;
}
