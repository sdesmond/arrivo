import type { Page, Request, Response } from "@playwright/test";

const SERVER_ACTION_TIMEOUT_MS = 5_000;

interface WaitForServerActionOptions {
  /** Substring the POST URL must contain, e.g. "/trips/" or "/packing/". */
  pathIncludes: string;
  /** Long enough for a real mutation under load, short enough not to stall a no-op gesture. */
  timeoutMs?: number;
  /** Explicit HTTP status expected from the action; 303 also accepts a fetch-action redirect. */
  expectedStatus?: number;
  /**
   * Whether the POST must actually happen. Default true: no response, or a non-2xx one, throws.
   * Pass false only where the gesture is legitimately allowed to be a no-op — a keyboard move that
   * lands back in its original position fires no POST at all, and those call sites retry.
   */
  required?: boolean;
}

/**
 * Waits for the POST a Next.js server action fires. Server actions POST back to the current page
 * URL rather than a dedicated endpoint, so callers scope by `pathIncludes` — which also means a
 * different action posting concurrently would match, so arm this only around a single interaction.
 *
 * Arm it BEFORE the gesture that triggers the action (mouse.up / Enter) and await it AFTER, so the
 * transaction commits and revalidatePath runs before a later reload can out-race persistence.
 *
 * By default a missing or failed POST throws here, at the gesture, rather than surfacing later as a
 * confusing post-reload order mismatch. `required: false` opts out for genuinely-optional gestures.
 */
export function waitForServerActionResponse(
  page: Page,
  { pathIncludes, timeoutMs = SERVER_ACTION_TIMEOUT_MS, required = true, expectedStatus }: WaitForServerActionOptions
): Promise<Response | null> {
  const pending = page.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().includes(pathIncludes),
    { timeout: timeoutMs }
  );

  if (!required) return pending.catch(() => null);

  return pending.then((response) => {
    const fetchRedirect =
      expectedStatus === 303 && response.status() === 200 && Boolean(response.headers()["x-action-redirect"]);
    if (expectedStatus === undefined ? !response.ok() : response.status() !== expectedStatus && !fetchRedirect) {
      throw new Error(`Server action POST to ${response.url()} failed with status ${response.status()}.`);
    }
    return response;
  });
}

/**
 * Resolves once the server action POST matching `pathIncludes` is over, whether its response finished or the
 * browser dropped it. A production server streams the action's revalidated payload and the router aborts the rest
 * once it has applied it (net::ERR_ABORTED), so `response.finished()` alone can wait forever. Arm before the gesture.
 * Resolves false when no such POST settles within the timeout, for gestures allowed to send nothing.
 */
export function waitForServerActionSettled(
  page: Page,
  { pathIncludes, timeoutMs = 10_000 }: { pathIncludes: string; timeoutMs?: number }
): Promise<boolean> {
  return new Promise((resolve) => {
    const matches = (request: Request) =>
      request.method() === "POST" &&
      request.headers()["next-action"] !== undefined &&
      request.url().includes(pathIncludes);
    const settle = (request: Request) => {
      if (!matches(request)) return;
      finish(true);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    function finish(settled: boolean) {
      clearTimeout(timer);
      page.off("requestfinished", settle);
      page.off("requestfailed", settle);
      resolve(settled);
    }
    page.on("requestfinished", settle);
    page.on("requestfailed", settle);
  });
}
