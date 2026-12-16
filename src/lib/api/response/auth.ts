import "server-only";
import { z } from "zod";
import type {
  AccountSetupResult,
  AccountSetupStatus,
  AdminRecoveryCompletion,
  AdminRecoveryStatus,
  PasswordPolicy,
  PasswordResetCompletion,
  PasswordResetStatus,
  SessionEnded,
  SignInResult,
} from "@/data/types";
import { defineResponse, type ResponseSchema } from "./define-response";

/** The new-password rules, as the setup, reset and recovery pages and the admin policy page read them. */
export const passwordPolicyResponse = defineResponse<PasswordPolicy>()("PasswordPolicy", {
  minLength: z.number().int().min(0),
  maxLength: z.number().int().min(0),
  minUppercase: z.number().int().min(0),
  minNumbers: z.number().int().min(0),
  minSpecial: z.number().int().min(0),
});
const policy = passwordPolicyResponse.schema as z.ZodType<PasswordPolicy>;

/** What every call that ends the caller's session sends; the client navigates to `redirectTo`. */
export const sessionEndedResponse = defineResponse<SessionEnded>()("SessionEnded", {
  signedOut: z.literal(true),
  redirectTo: z.string(),
});

/**
 * What sign-in sends (the password step, and an app's code step): signed in, or a second factor is owed. A browser's
 * session is in cookies, so it gets neither token. An app gets its tokens, or the ticket for the code step.
 */
export const signInResultResponse: ResponseSchema<SignInResult> = {
  name: "SignInResult",
  schema: z.union([
    z.strictObject({ mfaRequired: z.literal(false) }),
    z.strictObject({ mfaRequired: z.literal(false), sessionToken: z.string(), deviceToken: z.string() }),
    z.strictObject({ mfaRequired: z.literal(true) }),
    z.strictObject({ mfaRequired: z.literal(true), mfaTicket: z.string() }),
  ]),
};

/** What `GET /api/v1/account-setup` sends. */
export const accountSetupStatusResponse: ResponseSchema<AccountSetupStatus> = {
  name: "AccountSetupStatus",
  schema: z.union([
    z.strictObject({ state: z.literal("ready"), username: z.string(), policy }),
    z.strictObject({ state: z.literal("sign_out_required") }),
    z.strictObject({ state: z.literal("unavailable") }),
  ]),
};

/** What `POST /api/v1/account-setup/complete` sends. */
export const accountSetupResultResponse = defineResponse<AccountSetupResult>()("AccountSetupResult", {
  signedIn: z.boolean(),
});

/** What `GET /api/v1/admin-recovery` sends. `secret` and `qrDataUrl` are the one-time enrollment material. */
export const adminRecoveryStatusResponse: ResponseSchema<AdminRecoveryStatus> = {
  name: "AdminRecoveryStatus",
  schema: z.union([
    z.strictObject({ state: z.literal("ready"), policy, secret: z.string(), qrDataUrl: z.string() }),
    z.strictObject({ state: z.literal("unavailable") }),
  ]),
};

/** What `POST /api/v1/admin-recovery/complete` sends: the new one-time recovery codes. */
export const adminRecoveryCompletionResponse = defineResponse<AdminRecoveryCompletion>()("AdminRecoveryCompletion", {
  recoveryCodes: z.array(z.string()),
});

/** What `GET /api/v1/password-reset` sends. */
export const passwordResetStatusResponse: ResponseSchema<PasswordResetStatus> = {
  name: "PasswordResetStatus",
  schema: z.union([
    z.strictObject({ state: z.literal("ready"), policy }),
    z.strictObject({ state: z.literal("unavailable") }),
  ]),
};

/** What `POST /api/v1/password-reset/complete` sends. */
export const passwordResetCompletionResponse = defineResponse<PasswordResetCompletion>()("PasswordResetCompletion", {
  reset: z.literal(true),
});
