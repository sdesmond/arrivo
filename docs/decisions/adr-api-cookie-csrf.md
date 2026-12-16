# Require explicit same-origin web requests with cookie auth

Date: 2026-11-07. Status: accepted.

Accepted. A session cookie authenticates web mutations: `arrivo_session`, which names a server-side session and is authoritative when present, or otherwise an Auth.js session cookie. Mutation requests require `X-Arrivo-Client: web`, JSON or multipart content type, and `Sec-Fetch-Site: same-origin`. When Fetch Metadata is absent, Origin must equal the browser-facing request origin, using configured or forwarded origin resolution, including ports. Explicit same-site/cross-site metadata fails even if Origin matches.

No CORS headers or preflight support are introduced. The custom header forces cross-origin browser callers to preflight, while origin checks reject other apps on different ports of the same host. SameSite=Lax alone is insufficient. Invalid CSRF fails before writes. No environment variables, proxy changes or database migrations are needed.

Source: [API direction and phase 0 decisions](../plans/mobile-api.md).

API reads use the same session authentication, `X-Arrivo-Client: web`, and same-origin check, without requiring a content type. For GET only, when both Origin and Fetch Metadata are absent (as on plain HTTP hosts), Referer must match the browser-facing origin, including configured or forwarded origins and ports. Missing, malformed or foreign Referer fails; explicit Origin or Fetch Metadata takes precedence and cannot be rescued by Referer. Mutation requests retain their Origin fallback. Auth and origin checks run before the API rate limit and query validation. This prevents cross-origin pages from spending a visitor’s upstream search budget. GET query fields are validated through the endpoint body schema; repeated keys are 400 and schema failures are 422. Reads reject `Idempotency-Key` with 400 and return `Cache-Control: no-store`, including errors.

`POST /api/v1/auth/session` and its two-factor step `POST /api/v1/auth/session/mfa` create a session, so `apiRoute`'s `public` mode skips authentication and the per-user rate limit (sign-in has its own failure throttle). It keeps the origin check, which here guards against login CSRF, and accepts JSON only. `arrivo_session` is `HttpOnly`, `SameSite=Lax`, `Path=/` and `Secure` when the browser reached the server over HTTPS, so plain-HTTP installs work. Its `Max-Age` is only an upper bound: expiry is decided by the stored session.

## Amended for bearer requests

Date: 2026-12-10. A native app has no cookie to ride on, so the checks above, which exist because a browser attaches cookies to a request another site caused, do not apply to a request that authenticates with `Authorization: Bearer <session token>`: it skips `X-Arrivo-Client: web` and the origin check. A browser cannot add an `Authorization` header to a cross-site request without a preflight, and the API sends no CORS headers, so no other site can send one. The `Content-Type` rule stays.

The two credentials are never combined. A request with a bearer token and an `arrivo_session` or Auth.js session cookie is 400 `bad_request` before anything runs, since the cookie half would need the checks the bearer half skips. An invalid bearer token is 401 with no fallback to a cookie. A bearer token only resolves through the same `resolveSession` as the cookie, so expiry, revocation and the MFA enrollment restriction are unchanged.

Sign-in has no token yet, so for the two sign-in endpoints `X-Arrivo-Client: app` stands in: it skips the login-CSRF origin check, and the body's `client` must agree with it (422 otherwise), so a request that skipped the check can only be answered with tokens, never a cookie. Signed-in routes ignore that header: a cookie request still needs `web`. Ending a bearer session deletes its row and sets no cookie.

The `src/proxy.ts` Auth.js wrapper is skipped for a bearer or app request under `/api/v1`, because it would otherwise set Auth.js's csrf and callback-url cookies on an app response.
