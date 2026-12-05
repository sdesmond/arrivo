import { OriginUnavailableError } from "@/lib/api/errors";
import { trustedLinkOrigin } from "@/lib/request-origin";

export const ORIGIN_UNAVAILABLE_MESSAGE =
  "Setup links need a configured address. Set NEXTAUTH_URL (or AUTH_URL) to the http(s) address people use to reach Arrivo, then restart.";

/** The operator-configured origin for credential links. Call it before any write: without it no link can be built. */
export function requireLinkOrigin(): string {
  const origin = trustedLinkOrigin();
  if (!origin) throw new OriginUnavailableError(ORIGIN_UNAVAILABLE_MESSAGE);
  return origin;
}
