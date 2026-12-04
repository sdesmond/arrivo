import { apiRoute } from "@/lib/api/route";
import { previewAdminDeletion } from "@/lib/api/contract/admin";
import { previewAdminAccountDeletion } from "@/lib/services/admin-users";

export const GET = apiRoute(
  previewAdminDeletion,
  ({ actor, params }) => previewAdminAccountDeletion(actor, params.id),
  {
    admin: true,
  }
);
