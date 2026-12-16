import { passwordResetLinkCookie, resolvePasswordResetContext } from "@/lib/password-reset-session";
import { browserUrl, isHttpsRequest } from "@/lib/request-origin";

export const dynamic = "force-dynamic";

// Reset-link exchange. The link is `/account-reset/open?token=...`; this validates it (never consuming or extending
// it), swaps the token for a limited HttpOnly cookie, and redirects to a query-free URL so the token leaves the
// address bar, history and any Referer. Every failure clears the scoped cookie and ends on the same generic page.
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? undefined;
  const https = isHttpsRequest(request.headers);

  const headers = new Headers({
    Location: browserUrl("/account-reset", request).toString(),
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });

  const context = await resolvePasswordResetContext(token, { headers: request.headers, attempt: "exchange" });
  headers.append(
    "Set-Cookie",
    context.status === "ready" && token
      ? passwordResetLinkCookie.set(token, context.account.expiresAt, { https })
      : passwordResetLinkCookie.clear(https)
  );
  return new Response(null, { status: 303, headers });
}
