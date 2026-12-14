import { apiRoute } from "@/lib/api/route";
import { documentResponse } from "@/lib/api/response/documents";
import { updateDocument as updateContract, deleteDocument } from "@/lib/api/contract/documents";
import { updateDocument, removeDocument } from "@/lib/services/documents";
export const PATCH = apiRoute(
  updateContract,
  ({ actor, params, body, replay, expectedVersion }) =>
    updateDocument(actor, params.documentId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true, response: documentResponse }
);
export const DELETE = apiRoute(
  deleteDocument,
  ({ actor, params, body, replay, expectedVersion }) =>
    removeDocument(actor, params.documentId, body, replay, expectedVersion),
  { idempotent: {}, ifMatch: true }
);
