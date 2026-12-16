import "server-only";
import { streamRoute } from "@/lib/api/stream-route";
import { createLiveSyncResponse, subscribeUser } from "@/lib/trip-events";

export const GET = streamRoute(async ({ request, actor }) =>
  createLiveSyncResponse(request.signal, (callback) => subscribeUser(actor.userId, callback))
);
