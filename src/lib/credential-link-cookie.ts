/**
 * The limited cookie a credential link is exchanged for. It carries the raw link token, scoped to one path so the
 * browser sends it nowhere else, and never outlives the link. Each flow (setup, reset, recovery) picks its own name
 * and path; the attributes are shared here so they cannot drift apart.
 */
export interface CredentialLinkCookie {
  name: string;
  path: string;
  /** Set-Cookie value whose Max-Age is the link's remaining lifetime, floored to whole seconds. */
  set(token: string, expiresAt: string, options: { https: boolean; now?: Date }): string;
  /** Set-Cookie value that expires the cookie at once, with the attributes it was set with. */
  clear(https: boolean): string;
  /** Cookie-jar options that expire the cookie at once, for code that writes through `cookies()`. */
  clearOptions(https: boolean): { path: string; maxAge: 0; httpOnly: true; sameSite: "lax"; secure: boolean };
}

export function credentialLinkCookie(name: string, path: string): CredentialLinkCookie {
  const attributes = (maxAgeSeconds: number, https: boolean) =>
    `Path=${path}; Max-Age=${maxAgeSeconds}; HttpOnly; SameSite=Lax${https ? "; Secure" : ""}`;
  return {
    name,
    path,
    set(token, expiresAt, { https, now = new Date() }) {
      const remainingSeconds = Math.max(0, Math.floor((new Date(expiresAt).getTime() - now.getTime()) / 1000));
      return `${name}=${token}; ${attributes(remainingSeconds, https)}`;
    },
    clear(https) {
      return `${name}=; ${attributes(0, https)}`;
    },
    clearOptions(https) {
      return { path, maxAge: 0, httpOnly: true, sameSite: "lax", secure: https };
    },
  };
}
