import { completePasswordReset } from "@/lib/api/contract/password-reset";
import { apiRoute } from "@/lib/api/route";
import { passwordResetCompletionResponse } from "@/lib/api/response/auth";
import { finishPasswordReset } from "@/lib/services/password-reset";

export const POST = apiRoute(completePasswordReset, ({ body, headers }) => finishPasswordReset(body, headers), {
  public: true,
  response: passwordResetCompletionResponse,
});
