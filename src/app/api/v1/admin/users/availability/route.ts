import { apiRoute } from "@/lib/api/route";
import { usernameAvailabilityResponse } from "@/lib/api/response/admin";
import { checkUsernameAvailability as contract } from "@/lib/api/contract/admin";
import { checkUsernameAvailable } from "@/lib/services/admin-users";

export const GET = apiRoute(contract, ({ body }) => checkUsernameAvailable(body.username), {
  admin: true,
  response: usernameAvailabilityResponse,
});
