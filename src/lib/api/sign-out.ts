import { toast } from "sonner";
import { authRedirectPath, sessionEndedPath } from "./auth-redirect";
import { api, ApiClientError } from "./client";
import { endSession } from "./contract/auth";

// A 200 means the session ended even when its body cannot be read; a 401 means there was none left to end.
function signedOutFailurePath(error: ApiClientError): string | undefined {
  return authRedirectPath(error) ?? (error.status === 200 || error.status === 401 ? "/sign-in" : undefined);
}

/**
 * Signs this browser out and leaves with a full navigation, so no cached signed-in page survives. Answers false when
 * the user is still signed in; the failure has been shown.
 */
export async function signOutAndLeave(): Promise<boolean> {
  let path: string;
  try {
    path = sessionEndedPath(await api(endSession, { params: {}, body: {} })) ?? "/sign-in";
  } catch (error) {
    const failure = error as ApiClientError;
    const redirectPath = signedOutFailurePath(failure);
    if (!redirectPath) {
      toast.error(failure.message);
      return false;
    }
    path = redirectPath;
  }
  window.location.assign(path);
  return true;
}
