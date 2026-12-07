import type { DefaultSession, NextAuthConfig } from "next-auth";
import { logAuthError } from "@/lib/auth-logger";
import { isShortSessionExpired, type SessionTokenFields } from "@/lib/session-policy";

declare module "next-auth" {
  interface Session {
    user: DefaultSession["user"] & { id?: string; sessionVersion?: number; mfaEnrollmentRequired?: boolean };
  }
  interface User {
    sessionVersion?: number;
    deviceId?: string;
    keepSignedIn?: boolean;
    mfaEnrollmentRequired?: boolean;
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    mfaEnrollmentRequired?: boolean;
    sessionVersion?: SessionTokenFields["sessionVersion"];
    deviceId?: SessionTokenFields["deviceId"];
    keepSignedIn?: SessionTokenFields["keepSignedIn"];
    signedInAt?: SessionTokenFields["signedInAt"];
  }
}

// The database-free half of the Auth.js setup (the "split config" pattern). src/proxy.ts runs this on every
// request, so its jwt callback only applies the 12-hour "Keep me signed in" cutoff and re-issues the cookie to
// keep kept sessions sliding; src/auth.ts adds the provider, the adapter and the database-backed revocation
// check that pages, route handlers and auth actions run.
export const authConfig = {
  session: { strategy: "jwt" },
  logger: { error: logAuthError },
  providers: [],
  callbacks: {
    jwt: ({ token }) => (isShortSessionExpired(token) ? null : token),
    session({ session, token }) {
      if (token.sub) session.user.id = token.sub;
      session.user.sessionVersion = token.sessionVersion;
      session.user.mfaEnrollmentRequired = token.mfaEnrollmentRequired;
      return session;
    },
  },
  pages: { signIn: "/sign-in" },
} satisfies NextAuthConfig;
