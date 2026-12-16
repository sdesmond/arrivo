import { expect, it, vi } from "vitest";
import { createRefreshCoordinator } from "./refresh-coordinator";
it("serializes refreshes and retains a pending refresh requested during a transition", async () => {
  const coordinate = createRefreshCoordinator();
  let finishFirst: () => void = () => {};
  let finishSecond: () => void = () => {};
  const first = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishFirst = resolve;
      })
  );
  const second = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishSecond = resolve;
      })
  );
  const ignored = vi.fn(async () => {});
  const firstDone = coordinate(first);
  const secondDone = coordinate(second);
  const thirdDone = coordinate(ignored);
  expect(first).toHaveBeenCalledOnce();
  expect(second).not.toHaveBeenCalled();
  finishFirst();
  await firstDone;
  await Promise.resolve();
  expect(second).toHaveBeenCalledOnce();
  expect(ignored).not.toHaveBeenCalled();
  finishSecond();
  await Promise.all([secondDone, thirdDone]);
  expect(ignored).toHaveBeenCalledOnce();
});
it("releases the queue after a refresh fails", async () => {
  const coordinate = createRefreshCoordinator();
  const first = coordinate(async () => {
    throw new Error("failed");
  });
  const second = vi.fn(async () => {});
  const pending = coordinate(second);
  await expect(first).rejects.toThrow("failed");
  await pending;
  expect(second).toHaveBeenCalledOnce();
});

const GRACE_MS = 3000;

function historyHarness() {
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    change: () => {
      for (const listener of [...listeners]) listener();
    },
    count: () => listeners.size,
  };
}

it("releases a stuck refresh a grace period after a history change and re-issues it once", async () => {
  vi.useFakeTimers();
  try {
    const history = historyHarness();
    const coordinate = createRefreshCoordinator({ subscribeToHistory: history.subscribe });
    const refresh = vi.fn(() => new Promise<void>(() => {}));
    const done = coordinate(refresh);
    history.change();
    await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
    expect(refresh).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    // The released refresh runs once more so the page ends on fresh data.
    expect(refresh).toHaveBeenCalledTimes(2);
    history.change();
    await vi.advanceTimersByTimeAsync(GRACE_MS * 2);
    expect(refresh).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it("leaves a refresh alone when it settles within the grace period of a history change", async () => {
  vi.useFakeTimers();
  try {
    const history = historyHarness();
    const coordinate = createRefreshCoordinator({ subscribeToHistory: history.subscribe });
    let finish: () => void = () => {};
    const refresh = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const done = coordinate(refresh);
    history.change();
    await vi.advanceTimersByTimeAsync(GRACE_MS - 1);
    finish();
    await done;
    await vi.advanceTimersByTimeAsync(GRACE_MS * 2);
    expect(refresh).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("lets the queue advance after a released refresh", async () => {
  vi.useFakeTimers();
  try {
    const history = historyHarness();
    const coordinate = createRefreshCoordinator({ subscribeToHistory: history.subscribe });
    const calls: string[] = [];
    const stuck = vi.fn(() => {
      calls.push("stuck");
      return calls.length === 1 ? new Promise<void>(() => {}) : Promise.resolve();
    });
    const done = coordinate(stuck);
    const second = coordinate(async () => {
      calls.push("second");
    });
    history.change();
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    await Promise.all([done, second]);
    expect(calls).toEqual(["stuck", "stuck", "second"]);
  } finally {
    vi.useRealTimers();
  }
});

it("ignores a history change when no refresh is running", async () => {
  const history = historyHarness();
  const coordinate = createRefreshCoordinator({ subscribeToHistory: history.subscribe });
  const refresh = vi.fn(async () => {});
  await coordinate(refresh);
  expect(history.count()).toBe(0);
  history.change();
  expect(refresh).toHaveBeenCalledOnce();
});

it("does not re-issue a refresh that settled normally", async () => {
  const history = historyHarness();
  const coordinate = createRefreshCoordinator({ subscribeToHistory: history.subscribe });
  let finish: () => void = () => {};
  const refresh = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
  const done = coordinate(refresh);
  finish();
  await done;
  history.change();
  expect(refresh).toHaveBeenCalledOnce();
});

it("gives up on a refresh after the timeout without re-issuing it", async () => {
  vi.useFakeTimers();
  try {
    const history = historyHarness();
    const coordinate = createRefreshCoordinator({ subscribeToHistory: history.subscribe, timeoutMs: 15_000 });
    const refresh = vi.fn(() => new Promise<void>(() => {}));
    const done = coordinate(refresh);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(history.count()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(refresh).toHaveBeenCalledOnce();
    expect(history.count()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("ignores an error from the re-issued refresh", async () => {
  vi.useFakeTimers();
  try {
    const history = historyHarness();
    const coordinate = createRefreshCoordinator({ subscribeToHistory: history.subscribe });
    const refresh = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(() => new Promise<void>(() => {}))
      .mockRejectedValueOnce(new Error("reissue failed"));
    const done = coordinate(refresh);
    history.change();
    await vi.advanceTimersByTimeAsync(GRACE_MS);
    await expect(done).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
