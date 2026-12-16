import { type NextRequest, NextResponse } from "next/server";
import { browserUrl } from "@/lib/request-origin";
import { SESSION_COOKIE } from "@/lib/session-policy";

// Each entry covers itself and its sub-paths only, so a sibling such as `/setup-link` is not public by accident.
const PUBLIC_PATHS = [
  "/setup",
  "/account-setup",
  "/account-reset",
  "/account-recovery",
  "/sign-in",
  "/sign-up",
  "/api/v1",
  "/api/health",
  // Streams and stored files authenticate in the route, so an app holding only a bearer token is not redirected.
  "/api/storage",
  "/api/users/me/events",
];
// One exact segment between the two literals; `/api/trips/:id` itself and its other sub-paths stay protected.
const TRIP_EVENTS_PATH = /^\/api\/trips\/[^/]+\/events$/;

function isPublicPath(pathname: string): boolean {
  return (
    PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`)) || TRIP_EVENTS_PATH.test(pathname)
  );
}

// Pages and route handlers validate the session against the database.
export default function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;
  const isPublic =
    isPublicPath(pathname) ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname === "/icon.svg";
  if (!isPublic && !request.cookies.get(SESSION_COOKIE)?.value) {
    return NextResponse.redirect(browserUrl("/sign-in", request));
  }
  const response = NextResponse.next();
  // Setup links carry a credential: nothing on this route may be cached or leak a Referer.
  if (
    ["/account-setup", "/account-reset", "/account-recovery"].some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    )
  ) {
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
  }
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
