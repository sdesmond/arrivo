import "server-only";
import { z } from "zod";
import { ApiCapability, type ApiMeta } from "@/data/types";
import { defineResponse } from "./define-response";

export const metaResponse = defineResponse<ApiMeta>()("ApiMeta", {
  apiVersion: z.number().int(),
  capabilities: z.array(z.enum(ApiCapability)),
  idempotencyRetentionHours: z.number().int(),
});
