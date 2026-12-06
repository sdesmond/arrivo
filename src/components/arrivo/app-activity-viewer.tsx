"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { authRedirectPath } from "@/lib/api/auth-redirect";
import { api, ApiClientError } from "@/lib/api/client";
import { getActivity } from "@/lib/api/contract/admin";
import { Button } from "@/components/ui/button";
import type { ActivityPage, ActivityQuery } from "@/data/types";
import { formatInstant } from "@/lib/activity-dates";
import { useBrowserTimeZone } from "@/lib/browser-time-zone";
import { ActivityFilters, hasActivityFilters } from "./activity-filters";
import { AppActivity } from "./app-activity";

export interface AppActivityViewerProps {
  initialQuery: ActivityQuery;
  initialPage: ActivityPage;
}

type View = { kind: "page"; query: ActivityQuery; page: ActivityPage } | { kind: "forbidden" };

function toSearch(query: ActivityQuery): string {
  const params = new URLSearchParams();
  if (query.actorId) params.set("actor", query.actorId);
  if (query.type) params.set("type", query.type);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.cursor) params.set("cursor", query.cursor);
  const text = params.toString();
  return text ? `?${text}` : "";
}

function withoutCursor(query: ActivityQuery): ActivityQuery {
  const next = { ...query };
  delete next.cursor;
  return next;
}

export function AppActivityViewer({ initialQuery, initialPage }: AppActivityViewerProps) {
  const router = useRouter();
  const timeZone = useBrowserTimeZone();
  const [view, setView] = useState<View>({ kind: "page", query: initialQuery, page: initialPage });
  const [requested, setRequested] = useState<ActivityQuery>(initialQuery);
  // The cursor stack that belongs to `requested`, so Retry after a failed page change replays both together.
  const [requestedNewerCursors, setRequestedNewerCursors] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  // Cursors of the pages newer than the current one; client-held, so a reload offers only "Newest".
  const [newerCursors, setNewerCursors] = useState<string[]>([]);
  const latestRequest = useRef(0);
  const resultsRef = useRef<HTMLDivElement>(null);
  const focusResults = useRef(false);

  useEffect(() => {
    if (!loading && focusResults.current) {
      focusResults.current = false;
      resultsRef.current?.focus();
    }
  }, [loading, view]);

  async function load(next: ActivityQuery, nextNewerCursors: string[], moveFocus = false) {
    const request = ++latestRequest.current;
    setRequested(next);
    setRequestedNewerCursors(nextNewerCursors);
    setLoading(true);
    setFailed(false);
    focusResults.current = moveFocus;
    try {
      const page = await api(getActivity, { params: {}, body: next });
      // A newer request owns the screen; its answer is the one to show.
      if (request !== latestRequest.current) return;
      setView({ kind: "page", query: next, page });
      setNewerCursors(nextNewerCursors);
      window.history.replaceState(null, "", `${window.location.pathname}${toSearch(next)}`);
    } catch (error) {
      if (request !== latestRequest.current) return;
      const signInPath = authRedirectPath(error);
      if (signInPath) {
        router.push(signInPath);
      } else if (error instanceof ApiClientError && error.status === 403 && error.code === "forbidden") {
        setView({ kind: "forbidden" });
        window.history.replaceState(null, "", window.location.pathname);
      } else {
        setFailed(true);
      }
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }

  if (view.kind === "forbidden") {
    return (
      <p role="alert" className="mt-4 text-sm" style={{ color: "var(--fg-2)" }}>
        You no longer have administrator access.
      </p>
    );
  }

  const { page, query } = view;
  const filtered = hasActivityFilters(query);
  const loadedAt = <time dateTime={page.loadedAt}>{formatInstant(page.loadedAt, timeZone)}</time>;

  return (
    <div>
      <ActivityFilters
        query={requested}
        actors={page.actors}
        timeZone={timeZone}
        rangeError={Boolean(page.invalidRange) && !loading && !failed}
        onChange={(next) => void load(next, [])}
        onClear={() => void load({}, [])}
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="lg" onClick={() => void load(requested, requestedNewerCursors)}>
          Refresh
        </Button>
        <span className="text-xs" style={{ color: "var(--fg-3)" }}>
          Loaded {loadedAt}
        </span>
      </div>
      {failed ? (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-3 text-sm" style={{ color: "var(--fg)" }}>
          <span>Could not load activity. Showing results from {loadedAt}, which may be out of date.</span>
          <Button type="button" variant="outline" size="lg" onClick={() => void load(requested, requestedNewerCursors)}>
            Retry
          </Button>
        </div>
      ) : null}
      <div
        ref={resultsRef}
        tabIndex={-1}
        aria-busy={loading}
        aria-label="Activity results"
        role="region"
        className="outline-none"
      >
        {loading ? (
          <p role="status" className="mt-4 text-sm" style={{ color: "var(--fg-3)" }}>
            Loading activity…
          </p>
        ) : page.events.length === 0 ? (
          <p role="status" className="mt-4 text-sm" style={{ color: "var(--fg-3)" }}>
            {filtered ? "No activity matches these filters." : "No activity recorded yet."}
          </p>
        ) : (
          <AppActivity events={page.events} timeZone={timeZone} />
        )}
      </div>
      {loading ? null : (
        <nav aria-label="Activity pages" className="mt-4 flex flex-wrap gap-3">
          {query.cursor ? (
            <Button type="button" variant="outline" size="lg" onClick={() => void load(withoutCursor(query), [], true)}>
              Newest
            </Button>
          ) : null}
          {newerCursors.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() => {
                const previous = newerCursors[newerCursors.length - 1];
                void load(
                  { ...withoutCursor(query), ...(previous ? { cursor: previous } : {}) },
                  newerCursors.slice(0, -1),
                  true
                );
              }}
            >
              Newer
            </Button>
          ) : null}
          {page.nextCursor ? (
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={() =>
                void load({ ...query, cursor: page.nextCursor }, [...newerCursors, query.cursor ?? ""], true)
              }
            >
              Older
            </Button>
          ) : null}
        </nav>
      )}
    </div>
  );
}
