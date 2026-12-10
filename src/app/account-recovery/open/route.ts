import { adminRecoveryLinkCookie, resolveAdminRecoveryContext } from "@/lib/admin-recovery-session";
import { browserUrl, isHttpsRequest } from "@/lib/request-origin";

export const dynamic = "force-dynamic";

// Recovery-link exchange. The link is `/account-recovery/open?token=...`; this validates it (never consuming or extending
// it), swaps the token for a limited HttpOnly cookie, and redirects to a query-free URL so the token leaves the
// address bar, history and any Referer. An unusable link clears the scoped cookie.
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? undefined;
  const https = isHttpsRequest(request.headers);

  const headers = new Headers({
    Location: browserUrl("/account-recovery", request).toString(),
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });

  const context = await resolveAdminRecoveryContext(token, { headers: request.headers, attempt: "exchange" });
  if (context.status === "retry") {
    headers.delete("Location");
    return new Response("Something went wrong. Reload this page.", { status: 503, headers });
  }
  headers.append(
    "Set-Cookie",
    context.status === "ready" && token
      ? adminRecoveryLinkCookie.set(token, context.account.expiresAt, { https })
      : adminRecoveryLinkCookie.clear(https)
  );
  return new Response(null, { status: 303, headers });
}
