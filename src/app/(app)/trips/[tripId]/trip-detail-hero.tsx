"use client";
import { type ReactElement } from "react";
import Link from "next/link";
import { ChevronLeft, Share2, Calendar, MapPin, FileText, Users, Pencil, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TripCoverControls } from "@/components/arrivo/trip-cover-controls";
import { TripCover } from "@/components/arrivo/trip-cover";
import { CollaboratorRole, type TripDetailPayload } from "@/data/types";
import { getTripStatus, getTripDays, formatDate, pluralize } from "@/lib/utils";
interface TripDetailHeroProps {
  detail: TripDetailPayload;
  nowISO: string;
  dateFormat: string;
  onEdit: () => void;
  onShare?: () => void;
  onLeave?: () => void;
}
export function TripDetailHero({
  detail,
  nowISO,
  dateFormat,
  onEdit,
  onShare,
  onLeave,
}: TripDetailHeroProps): ReactElement {
  const now = new Date(nowISO);
  const { trip, days, unscheduledEvents, docs, collaborators, accessRole } = detail;
  const canEdit = accessRole !== CollaboratorRole.Viewer;
  const canManage = accessRole === CollaboratorRole.Manager;
  const eventCount = days.reduce((count, day) => count + day.events.length, 0) + unscheduledEvents.length;
  const dayTotal = trip.startDate && trip.endDate ? getTripDays(trip.startDate, trip.endDate) : days.length;
  const dayN =
    trip.startDate && dayTotal > 0
      ? Math.max(1, Math.min(getTripDays(trip.startDate, nowISO.slice(0, 10)), dayTotal))
      : 0;
  const status = getTripStatus(trip.startDate, trip.endDate, now);
  const heroStatusLabel = trip.startDate && trip.endDate ? `${status.toUpperCase()} TRIP` : "UNSCHEDULED TRIP";
  const heroDateLine =
    trip.startDate && trip.endDate
      ? `${formatDate(trip.startDate, dateFormat)} — ${formatDate(trip.endDate, dateFormat)}`
      : "";
  return (
    <>
      {/* Crumb bar */}
      <div
        className="flex items-center gap-2 px-4 lg:px-6 py-2.5 shrink-0"
        style={{ borderBottom: "1px solid var(--line)" }}
      >
        <Link
          href="/trips"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 font-medium h-7 transition-colors hover:bg-surface"
          style={{ fontSize: "var(--fs-13)", color: "var(--fg)" }}
        >
          <ChevronLeft size={14} strokeWidth={1.5} />
          Trips
        </Link>
        <span style={{ color: "var(--fg-4)", fontSize: "var(--fs-13)" }}>/</span>
        <span style={{ fontSize: "var(--fs-13)", fontWeight: "var(--fw-medium)", color: "var(--fg)" }}>
          {trip.name}
        </span>
        <span className="flex-1" />
        <div className="flex items-center gap-2">
          {canEdit ? (
            <Button variant="outline" size="sm" onClick={onEdit}>
              <Pencil size={13} strokeWidth={1.5} />
              Edit
            </Button>
          ) : null}
          {canManage && onShare ? (
            <Button variant="outline" size="sm" onClick={onShare}>
              <Share2 size={13} strokeWidth={1.5} />
              Share
            </Button>
          ) : null}
          {/* Self-exit for editors/viewers only — managers (including the creator) never get it. */}
          {!canManage && onLeave ? (
            <Button
              variant="outline"
              size="sm"
              onClick={onLeave}
              aria-label={`Leave trip ${trip.name}`}
              style={{ minHeight: 44, minWidth: 44 }}
            >
              <LogOut size={13} strokeWidth={1.5} />
              Leave trip
            </Button>
          ) : null}
        </div>
      </div>
      {/* Hero */}
      <div className="relative shrink-0" style={{ minHeight: 260 }}>
        <TripCoverControls trip={trip} canEdit={canEdit} />
        <TripCover
          name={trip.name}
          country=""
          metaTag={heroStatusLabel}
          showCity={false}
          style={{ minHeight: 260 }}
          coverImageUrl={trip.coverImageUrl}
          destinationCountry={trip.destinationCountry}
        />
        <div className="absolute inset-0 pointer-events-none" style={{ background: "var(--cover-scrim)" }} />
        <div className="absolute bottom-0 left-0 right-0 p-5 lg:p-6">
          <div
            style={{
              fontFamily: "var(--font-mono-family, ui-monospace)",
              fontSize: "var(--fs-10-5)",
              fontWeight: "var(--fw-medium)",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "var(--cover-text-dim)",
              marginBottom: 6,
            }}
          >
            {heroDateLine}
          </div>
          <h1
            style={{
              fontFamily: "var(--font-heading-family, ui-sans-serif)",
              // eslint-disable-next-line no-restricted-syntax -- fluid hero heading: clamp() has no --fs-* token equivalent
              fontSize: "clamp(28px, 5vw, 40px)",
              fontWeight: "var(--fw-extrabold)",
              letterSpacing: "-0.03em",
              color: "var(--cover-text)",
              lineHeight: 1.05,
              marginBottom: 10,
            }}
          >
            {trip.name}
          </h1>
          <div
            className="flex items-center gap-4 flex-wrap"
            style={{ color: "var(--cover-text-sub)", fontSize: "var(--fs-12-5)" }}
          >
            <span className="flex items-center gap-1.5">
              <Calendar size={13} strokeWidth={1.5} />
              {dayTotal > 0
                ? `${dayTotal} ${pluralize(dayTotal, "day")}${status === "active" ? ` · day ${dayN} today` : ""}`
                : "0 days"}
            </span>
            <span className="flex items-center gap-1.5">
              <MapPin size={13} strokeWidth={1.5} />
              {eventCount} {pluralize(eventCount, "place")}
            </span>
            <span className="flex items-center gap-1.5">
              <FileText size={13} strokeWidth={1.5} />
              {docs.length} {pluralize(docs.length, "doc")}
            </span>
            <span className="flex items-center gap-1.5">
              <Users size={13} strokeWidth={1.5} />
              {collaborators.length} {pluralize(collaborators.length, "collaborator")}
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
