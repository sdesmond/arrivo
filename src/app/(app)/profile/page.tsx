import { readMfaPolicy } from "@/lib/mfa-policy";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth-helpers";
import { getSharedOwnedTrips, getUserById } from "@/lib/queries";
import { db } from "@/db";
import { getMfaStatus } from "@/lib/mfa-store";
import { loadPasswordPolicy } from "@/lib/password-policy-store";
import { currentSessionTokenHash, listUserSessions } from "@/lib/user-sessions";
import { isFieldEncryptionConfigured } from "@/lib/field-encryption";
import { detectPreferredCurrency } from "@/lib/utils";
import { ProfilePageClient } from "./page-client";

export default async function ProfilePage() {
  const session = await requireUser();
  const currentTokenHash = await currentSessionTokenHash();
  const [user, mfaStatus, sessions, sharedOwnedTrips, passwordPolicy, mfaPolicy] = await Promise.all([
    getUserById(session.id!),
    getMfaStatus(session.id!),
    listUserSessions(session.id!, currentTokenHash),
    getSharedOwnedTrips(session.id!),
    loadPasswordPolicy(db),
    readMfaPolicy(db, session.id!),
  ]);

  if (!user) return null;

  const acceptLanguage = (await headers()).get("accept-language") ?? "";
  const currency = user.currency ?? detectPreferredCurrency(acceptLanguage);

  return (
    <ProfilePageClient
      user={{ ...user, currency }}
      mfaStatus={mfaStatus}
      mfaRequired={mfaPolicy.required}
      sessions={sessions}
      encryptionConfigured={isFieldEncryptionConfigured()}
      sharedOwnedTrips={sharedOwnedTrips}
      passwordPolicy={passwordPolicy}
    />
  );
}
