import { apiRoute } from "@/lib/api/route";
import { getUpdateStatus as contract } from "@/lib/api/contract/admin";
import { getAvailableUpdate } from "@/lib/update-check";

export const GET = apiRoute(contract, async () => ({ update: await getAvailableUpdate() }), { admin: true });
