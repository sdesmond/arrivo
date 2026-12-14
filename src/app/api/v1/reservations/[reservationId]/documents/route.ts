import { apiRoute } from "@/lib/api/route";
import { documentResponse } from "@/lib/api/response/documents";
import { uploadReservationDocument } from "@/lib/api/contract/documents";
import { uploadReservationDocument as upload } from "@/lib/services/documents";
// Multipart: no `Idempotency-Key`. The client document id in the form makes a retry of the same file safe.
export const POST = apiRoute(
  uploadReservationDocument,
  ({ actor, params, body, file }) => upload(actor, params.reservationId, body, file!),
  { response: documentResponse }
);
