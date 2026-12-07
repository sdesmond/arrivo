import { apiRoute } from "@/lib/api/route";
import { getAppRole } from "@/lib/api/contract/profile";
import { isAppAdmin } from "@/lib/app-roles";

export const GET = apiRoute(getAppRole, async ({ actor }) => ({ isAdmin: await isAppAdmin(actor.userId) }));
