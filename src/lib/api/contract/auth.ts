import { z } from "zod";
import { SessionClient, type SessionEnded, type SignInResult } from "@/data/types";
import { defineEndpoint } from "../endpoint";

/**
 * Password sign-in. The username and password are deliberately not constrained here: the credential check judges empty
 * and oversize input itself, so each is recorded as a failed sign-in and answered like any other wrong password.
 */
export const createSession = defineEndpoint<SignInResult>()({
  method: "POST",
  path: "/api/v1/auth/session",
  params: z.object({}),
  body: z.strictObject({
    client: z.literal(SessionClient.Web),
    username: z.string(),
    password: z.string(),
    keepSignedIn: z.boolean().optional(),
  }),
});

/**
 * The code step of a two-factor sign-in. The ticket from the password step travels only in its cookie, which the
 * browser sends to this path alone. The code is unconstrained so that the sign-in check judges and records every one.
 */
export const completeMfaSession = defineEndpoint<void>()({
  method: "POST",
  path: "/api/v1/auth/session/mfa",
  params: z.object({}),
  body: z.strictObject({
    client: z.literal(SessionClient.Web),
    code: z.string(),
    remember: z.boolean().optional(),
  }),
  status: 204,
});

/** Sign-out. The cookie names the session, so the body is empty. */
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
