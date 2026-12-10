import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";
import { browserUrl } from "@/lib/request-origin";
import { isAppClientRequest, readBearerToken, SESSION_COOKIE } from "@/lib/session-policy";

// Each entry covers itself and its sub-paths only, so a sibling such as `/setup-link` is not public by accident.
const PUBLIC_PATHS = [
  "/setup",
  "/account-setup",
  "/account-reset",
  "/account-recovery",
  "/sign-in",
  "/sign-up",
  "/api/auth",
  "/api/v1",
  "/api/health",
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

// The database-free config: this runs on every request, so it only checks that a database session cookie is present
// or that the Auth.js JWT is good (re-issuing it, which keeps those sessions sliding). Whether either session is still
// valid is checked by resolveSessionUser(), behind requireUser() in pages and the storage and event routes, and behind
// requireApiUser() in /api/v1.
const { auth } = NextAuth(authConfig);

const authProxy = auth((req) => {
  const { pathname } = req.nextUrl;
  const isPublic =
    isPublicPath(pathname) ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname === "/icon.svg";
  if (!req.auth && !req.cookies?.get(SESSION_COOKIE)?.value && !isPublic) {
    return NextResponse.redirect(browserUrl("/sign-in", req));
  }
  // Setup links carry a credential: nothing on this route may be cached or leak a Referer.
  if (
    ["/account-setup", "/account-reset", "/account-recovery"].some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    )
  ) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  }
});

// An app keeps no cookies, so Auth.js has nothing to check or refresh for it, and its csrf and callback-url cookies
// would be the one thing an app response sets. Everything under /api/v1 is public to this proxy anyway.
export default function proxy(...args: Parameters<typeof authProxy>): ReturnType<typeof authProxy> {
  const [request] = args;
  const isApp = readBearerToken(request.headers) !== undefined || isAppClientRequest(request.headers);
  if (isApp && request.nextUrl.pathname.startsWith("/api/v1/")) return NextResponse.next();
  return authProxy(...args);
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
