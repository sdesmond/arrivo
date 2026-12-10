// Decides whether a signed-in token is still good. Kept free of I/O so the rules are unit-tested; the jwt
// callback in src/auth.ts loads the state with getSessionState() and drops the token when this says so.

// The database session cookie (src/lib/db-session.ts). Named here so src/proxy.ts can read it without the database.
export const SESSION_COOKIE = "arrivo_session";

// Auth.js's session cookie: plain or __Secure- (HTTPS), split into numbered chunks when large.
export const AUTH_JS_SESSION_COOKIE = /^(__Secure-)?authjs\.session-token(\.\d+)?$/;

/** The token of an `Authorization: Bearer` header: an app client's session. Any other scheme or an empty token is none. */
export function readBearerToken(headers: Headers): string | undefined {
  return /^Bearer +(\S+)$/i.exec(headers.get("authorization")?.trim() ?? "")?.[1];
}

/** Whether the request holds a browser session cookie of either kind. A cookie with an empty value does not count. */
export function carriesSessionCookie(headers: Headers): boolean {
  return (headers.get("cookie") ?? "").split(";").some((part) => {
    const [name, ...value] = part.trim().split("=");
    return value.join("=") !== "" && (name === SESSION_COOKIE || AUTH_JS_SESSION_COOKIE.test(name));
  });
}

/** `X-Arrivo-Client: app`: a native client, which holds no cookies and sends no browser origin metadata. */
export function isAppClientRequest(headers: Headers): boolean {
  return headers.get("x-arrivo-client") === "app";
}

// "Keep me signed in" unticked: signed out this long after signing in. (A cookie that ends when the browser
// closes isn't possible here: Auth.js re-issues the session cookie with a fresh expiry on every request.)
export const SHORT_SESSION_MS = 12 * 60 * 60 * 1000;

export interface SessionTokenFields {
  sessionVersion?: number;
  deviceId?: string;
  keepSignedIn?: boolean;
  signedInAt?: number;
}

export interface SessionState {
  sessionVersion: number;
  deviceActive: boolean;
}

// The only rule that needs no database, so src/proxy.ts applies it on every request. Fields missing on tokens from
// before "Keep me signed in" existed count as kept.
export function isShortSessionExpired(token: SessionTokenFields, now = Date.now()): boolean {
  return token.keepSignedIn === false && token.signedInAt !== undefined && now - token.signedInAt > SHORT_SESSION_MS;
}

export function isTokenRevoked(token: SessionTokenFields, state: SessionState | undefined, now = Date.now()): boolean {
  // Deleted user, or signed out everywhere since this token was issued.
  if (!state || state.sessionVersion !== (token.sessionVersion ?? 0)) return true;
  // This browser was removed under Profile → Security. Tokens from before browsers were tracked have no id.
  if (token.deviceId && !state.deviceActive) return true;
  return isShortSessionExpired(token, now);
}
