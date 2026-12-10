"use client";

import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { SessionClient, type SessionSummary } from "@/data/types";
import { removeSession } from "@/lib/api/contract/account-security";
import { useApiMutation } from "@/lib/api/use-api-mutation";

interface SessionsListProps {
  sessions: SessionSummary[];
}

const DETAIL_STYLE: React.CSSProperties = { fontSize: "calc(12px * var(--font-scale))", color: "var(--fg-3)" };

const formatDate = (iso: string) => format(parseISO(iso), "MMM d, yyyy");

export function SessionsList({ sessions }: SessionsListProps) {
  const { mutate, isPending } = useApiMutation(removeSession);

  if (sessions.length === 0) {
    return <p style={DETAIL_STYLE}>No sessions yet.</p>;
  }

  return (
    <ul aria-label="Your sessions" className="flex flex-col gap-2">
      {sessions.map((session) => (
        <li
          key={session.id}
          className="flex items-center justify-between gap-3 rounded-lg px-3 py-2"
          style={{ border: "1px solid var(--line)" }}
        >
          <div className="flex min-w-0 flex-col">
            <span style={{ color: "var(--fg)" }}>
              {session.label}
              {session.isCurrent && <span style={{ color: "var(--fg-2)" }}> · This browser</span>}
            </span>
            <span style={DETAIL_STYLE}>
              {session.client === SessionClient.App ? "App" : "Browser"} · Last used {formatDate(session.lastUsedAt)}
            </span>
          </div>
          <Button
            variant="outline"
            className="h-11 shrink-0"
            aria-label={`Sign out ${session.label}${session.isCurrent ? " (this browser)" : ""}`}
            disabled={isPending}
            onClick={() => void mutate({ params: { id: session.id }, body: {} })}
          >
            Sign out
          </Button>
        </li>
      ))}
    </ul>
  );
}
