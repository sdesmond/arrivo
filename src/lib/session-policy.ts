// The database session cookie (src/lib/db-session.ts). Named here so src/proxy.ts can read it without the database.
export const SESSION_COOKIE = "arrivo_session";

/** The token of an `Authorization: Bearer` header: an app client's session. Any other scheme or an empty token is none. */
export function readBearerToken(headers: Headers): string | undefined {
  return /^Bearer +(\S+)$/i.exec(headers.get("authorization")?.trim() ?? "")?.[1];
}

/** Whether the request holds a Arrivo browser session cookie. A cookie with an empty value does not count. */
export function carriesSessionCookie(headers: Headers): boolean {
  return (headers.get("cookie") ?? "").split(";").some((part) => {
    const [name, ...value] = part.trim().split("=");
    return name === SESSION_COOKIE && value.join("=") !== "";
  });
}

/** `X-Arrivo-Client: app`: a native client, which holds no cookies and sends no browser origin metadata. */
export function isAppClientRequest(headers: Headers): boolean {
  return headers.get("x-arrivo-client") === "app";
}

// "Keep me signed in" unticked: signed out this long after signing in.
export const SHORT_SESSION_MS = 12 * 60 * 60 * 1000;
