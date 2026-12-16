import { z } from "zod";
import { SessionClient, type SessionEnded, type SignInResult } from "@/data/types";
import { defineEndpoint } from "../endpoint";

// What an app adds to both sign-in steps: a name for the session and the device (shown to its owner when sessions
// are listed) and the device token from an earlier sign-in, if it has one.
const appFields = {
  label: z.string().trim().min(1).max(80),
  deviceToken: z.string().min(1).max(200).optional(),
};

/**
 * Password sign-in. A browser (`client: "web"`) gets its session in cookies; an app (`client: "app"`, with the
 * `X-Arrivo-Client: app` header) gets tokens in the response. The username and password are deliberately not constrained here: the credential check judges empty
 * and oversize input itself, so each is recorded as a failed sign-in and answered like any other wrong password.
 */
export const createSession = defineEndpoint<SignInResult>()({
  method: "POST",
  path: "/api/v1/auth/session",
  params: z.object({}),
  body: z.discriminatedUnion("client", [
    z.strictObject({
      client: z.literal(SessionClient.Web),
      username: z.string(),
      password: z.string(),
      keepSignedIn: z.boolean().optional(),
    }),
    z.strictObject({
      client: z.literal(SessionClient.App),
      username: z.string(),
      password: z.string(),
      keepSignedIn: z.boolean().optional(),
      ...appFields,
    }),
  ]),
});

/**
 * The code step of a two-factor sign-in. A browser's ticket from the password step travels only in its cookie, which
 * the browser sends to this path alone; an app sends it in the body. The code is unconstrained so that the sign-in
 * check judges and records every one. A browser is answered 204; an app, the same result as password sign-in.
 */
export const completeMfaSession = defineEndpoint<SignInResult | null>()({
  method: "POST",
  path: "/api/v1/auth/session/mfa",
  params: z.object({}),
  body: z.discriminatedUnion("client", [
    z.strictObject({
      client: z.literal(SessionClient.Web),
      code: z.string(),
      remember: z.boolean().optional(),
    }),
    z.strictObject({
      client: z.literal(SessionClient.App),
      code: z.string(),
      remember: z.boolean().optional(),
      mfaTicket: z.string(),
      ...appFields,
    }),
  ]),
  noContentWhenNull: true,
});

/** Sign-out. The cookie or bearer token names the session, so the body is empty. */
export const endSession = defineEndpoint<SessionEnded>()({
  method: "DELETE",
  path: "/api/v1/auth/session",
  params: z.object({}),
  body: z.strictObject({}),
});

/**
 * Creates the first admin on a fresh install and signs them in. Public, since no account exists yet. Every field is
 * unconstrained here: the service judges and words each, so the form shows the same messages the action did.
 */
export const createFirstAdmin = defineEndpoint<void>()({
  method: "POST",
  path: "/api/v1/setup",
  params: z.object({}),
  body: z.strictObject({
    client: z.literal(SessionClient.Web),
    username: z.string(),
    name: z.string(),
    password: z.string(),
    confirmPassword: z.string(),
  }),
  status: 204,
});
