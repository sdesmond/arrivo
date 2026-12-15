import { getPasswordReset } from "@/lib/api/contract/password-reset";
import { apiRoute } from "@/lib/api/route";
import { passwordResetStatusResponse } from "@/lib/api/response/auth";
import { getPasswordResetStatus } from "@/lib/services/password-reset";

export const GET = apiRoute(getPasswordReset, ({ headers }) => getPasswordResetStatus(headers), {
  public: true,
  response: passwordResetStatusResponse,
});
