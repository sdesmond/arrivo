type Refresh = () => Promise<void>;
interface PendingRefresh {
  refresh: Refresh;
  resolve: () => void;
  reject: (error: unknown) => void;
  /** A release re-issues the refresh once; the re-issue itself is never re-issued. */
  reissued?: boolean;
}
interface CoordinatorOptions {
  /** Calls the listener on every `pushState`, `replaceState` and `popstate`; returns the unsubscribe. */
  subscribeToHistory?: (listener: () => void) => () => void;
  /** Last resort for a refresh that never settles and never sees a history change. */
  timeoutMs?: number;
  /** How long a refresh gets to settle on its own after a history change lands on it. */
  graceMs?: number;
}

// Next discards a router transition that a navigation lands on top of, and never settles it, so the hook's
// pending flag stays true (vercel/next.js#100489, still open on 16.4.6; the resolve-on-discard patch and #100502
// did not fix it here). A history change is the signal that happened, so the coordinator does not trust
// transition settlement. The timeout is long on purpose: overlapping refreshes abort each other, so a short one
// would cause the storm it is meant to end. Once Next fixes the issue the release stays harmless: it fires only
// when a history change lands on a running refresh.
const DEFAULT_TIMEOUT_MS = 15_000;
// A healthy refresh usually settles right after the history change, and releasing it then would start a second
// refresh while the first is still in flight.
const DEFAULT_GRACE_MS = 3000;

export function subscribeToWindowHistory(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const originalPush = window.history.pushState;
  const originalReplace = window.history.replaceState;
  const pushState: History["pushState"] = function (this: History, ...args) {
    const result = originalPush.apply(this, args);
    listener();
    return result;
  };
  const replaceState: History["replaceState"] = function (this: History, ...args) {
    const result = originalReplace.apply(this, args);
    listener();
    return result;
  };
  window.history.pushState = pushState;
  window.history.replaceState = replaceState;
  window.addEventListener("popstate", listener);
  return () => {
    // Leave a wrapper someone else installed after ours in place.
    if (window.history.pushState === pushState) window.history.pushState = originalPush;
    if (window.history.replaceState === replaceState) window.history.replaceState = originalReplace;
    window.removeEventListener("popstate", listener);
  };
}

/** Runs router transitions one at a time, including requests made while a prior transition is pending. */
export function createRefreshCoordinator(options: CoordinatorOptions = {}) {
  const subscribe = options.subscribeToHistory ?? subscribeToWindowHistory;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS;
  const queue: PendingRefresh[] = [];
  let running = false;
  function advance(): void {
    if (running) return;
    const next = queue.shift();
    if (!next) return;
    running = true;
    let finish: (released: boolean) => void = () => undefined;
    const released = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = subscribe(() => {
      graceTimer ??= setTimeout(() => finish(true), graceMs);
    });
    const timer = setTimeout(() => finish(false), timeoutMs);
    let result: Promise<void>;
    try {
      result = next.refresh();
    } catch (error) {
      result = Promise.reject(error);
    }
    function settle(): void {
      clearTimeout(timer);
      clearTimeout(graceTimer);
      unsubscribe();
      running = false;
    }
    void Promise.race([result.then(() => false), released]).then(
      (wasReleased) => {
        settle();
        // The page may have rendered against the route it just left, so fetch it once more.
        if (wasReleased && !next.reissued) {
          queue.unshift({ refresh: next.refresh, resolve: () => undefined, reject: () => undefined, reissued: true });
        }
        next.resolve();
        advance();
      },
      (error: unknown) => {
        settle();
        next.reject(error);
        advance();
      }
    );
    // A refresh abandoned by a release or the timeout may still reject later; nothing is waiting on it.
    result.catch(() => undefined);
  }
  return (refresh: Refresh): Promise<void> =>
    new Promise((resolve, reject) => {
      queue.push({ refresh, resolve, reject });
      advance();
    });
}

export const coordinateRefresh = createRefreshCoordinator();
