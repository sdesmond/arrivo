"use client";

import { useRouter } from "next/navigation";
import { api } from "@/lib/api/client";
import { saveUserMfaRequirement } from "@/lib/api/contract/admin";
import { MfaRequirementControl, saveRequirement } from "./mfa-policy-settings";

interface UserMfaRequirementProps {
  userId: string;
  required?: boolean;
  instanceRequired?: boolean;
}

export function UserMfaRequirement({ userId, required, instanceRequired }: UserMfaRequirementProps) {
  const router = useRouter();
  return (
    <MfaRequirementControl
      required={required ?? false}
      unavailable={typeof required !== "boolean" || typeof instanceRequired !== "boolean"}
      inherited={instanceRequired}
      label="Require 2FA"
      onSave={(next, expected) =>
        saveRequirement(
          () => api(saveUserMfaRequirement, { params: { id: userId }, body: { required: next, expected } }),
          (path) => router.push(path)
        )
      }
    />
  );
}
