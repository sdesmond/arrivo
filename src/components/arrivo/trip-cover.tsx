"use client";

import { useState, useRef, useEffect, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import * as LucideIcons from "lucide-react";
import { useTheme } from "next-themes";
import { getTint } from "@/lib/trip-tints";
import { cn, extractCity, parseGraphicCover } from "@/lib/utils";

const graphicIconLookup = LucideIcons as unknown as Record<
  string,
  React.ComponentType<{ size?: number; strokeWidth?: number; style?: React.CSSProperties }>
>;

interface TripCoverProps {
  name: string;
  country?: string;
  metaTag?: string;
  showCity?: boolean;
  className?: string;
  style?: React.CSSProperties;
  coverImageUrl?: string;
  destinationName?: string;
  destinationCountry?: string;
}

function toGraphicIconKey(iconName: string): string {
  return iconName
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function renderGraphicIcon(iconName: string): ReactNode {
  const IconComponent = graphicIconLookup[toGraphicIconKey(iconName)];
  if (!IconComponent) return null;
  return <IconComponent size={128} strokeWidth={1.5} style={{ color: "white" }} />;
}

export function TripCover({
  name,
  country,
  metaTag,
  showCity = true,
  className,
  style,
  coverImageUrl,
  destinationName,
  destinationCountry,
}: TripCoverProps) {
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const isMountedRef = useRef(true);
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const normalizedCoverImageUrl = coverImageUrl?.trim() ?? "";
  const [failedCoverImageUrl, setFailedCoverImageUrl] = useState<string | null>(null);

  const dark = mounted && resolvedTheme === "dark";
  const tint = getTint(name, dark);
  const activeCoverImageUrl = failedCoverImageUrl === normalizedCoverImageUrl ? "" : normalizedCoverImageUrl;
  const graphicCover = parseGraphicCover(activeCoverImageUrl);
  const isImageUrl =
    activeCoverImageUrl.startsWith("http://") ||
    activeCoverImageUrl.startsWith("https://") ||
    activeCoverImageUrl.startsWith("/");
  const photoCoverImageUrl = activeCoverImageUrl && !graphicCover && isImageUrl ? activeCoverImageUrl : null;
  const overlayLocation = extractCity(destinationName) || destinationCountry?.trim() || country;
  const graphicIconEl = graphicCover ? renderGraphicIcon(graphicCover.icon) : null;

  return (
    <div
      className={cn("relative overflow-hidden", className)}
      style={{ background: graphicCover?.color ?? tint, ...style }}
    >
      {photoCoverImageUrl ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={photoCoverImageUrl}
            src={photoCoverImageUrl}
            alt=""
            role="presentation"
            onError={() => {
              if (isMountedRef.current) setFailedCoverImageUrl(normalizedCoverImageUrl);
            }}
            onLoad={() => {
              if (isMountedRef.current) setFailedCoverImageUrl(null);
            }}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
        </>
      ) : !graphicCover ? (
        <div className="cover-stripes absolute inset-0" />
      ) : null}

      {graphicCover && graphicCover.pattern !== "none" ? (
        <div className={`cover-pattern-${graphicCover.pattern} absolute inset-0`} />
      ) : null}

      {graphicIconEl ? (
        <div className="absolute inset-0 flex items-center justify-center" style={{ zIndex: 1 }}>
          {graphicIconEl}
        </div>
      ) : null}

      {/* Top scrim: holds the white meta tag at 4.5:1 on light covers */}
      {metaTag && (
        <div
          data-testid="cover-top-scrim"
          className="absolute inset-x-0 top-0 pointer-events-none"
          style={{ height: 112, background: "var(--cover-scrim-top)" }}
        />
      )}

      {/* Meta tag (top-left) */}
      {metaTag && (
        <div
          className="absolute left-3 top-2.5 z-10"
          style={{
            fontFamily: "var(--font-mono-family, ui-monospace)",
            fontSize: "var(--fs-10-5)",
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            color: "white",
            textShadow: "0 1px 4px rgba(0,0,0,0.5)",
            background: "rgba(255,255,255,0.06)",
            backdropFilter: "blur(4px)",
            padding: "3px 7px",
            borderRadius: 6,
          }}
        >
          {metaTag}
        </div>
      )}

      {/* City overlay (bottom-left) */}
      {showCity && (
        <div
          className="absolute bottom-3.5 left-3.5 z-10"
          style={{
            fontFamily: "var(--font-heading-family, ui-sans-serif)",
            fontWeight: "var(--fw-bold)",
            fontSize: "var(--fs-26)",
            letterSpacing: "-0.02em",
            color: "white",
            lineHeight: 1.05,
            textShadow: "0 1px 4px rgba(0,0,0,0.5)",
            background: "rgba(255,255,255,0.06)",
            padding: "6px 10px",
            borderRadius: 6,
            backdropFilter: "blur(4px)",
          }}
        >
          {name}
          {overlayLocation && (
            <span
              style={{
                display: "block",
                fontFamily: "var(--font-mono-family, ui-monospace)",
                fontWeight: "var(--fw-regular)",
                fontSize: "var(--fs-10-5)",
                letterSpacing: "0.06em",
                color: "rgba(255,255,255,0.8)",
                textTransform: "uppercase",
                marginTop: 4,
              }}
            >
              {overlayLocation}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
