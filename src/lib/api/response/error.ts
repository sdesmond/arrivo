import "server-only";
import { z } from "zod";
import { CollaboratorRole } from "@/data/types";

/** The envelope `errorResponse` sends for every failure; `confirmation` is whatever the service attached. */
export const errorResponseSchema = {
  name: "ErrorEnvelope",
  schema: z.strictObject({
    error: z.strictObject({
      code: z.string(),
      message: z.string(),
      fields: z.record(z.string(), z.array(z.string())).optional(),
      requiredRole: z.enum(CollaboratorRole).optional(),
      confirmation: z.unknown().optional(),
      policy: z
        .strictObject({
          minLength: z.number().int(),
          maxLength: z.number().int(),
          minUppercase: z.number().int(),
          minNumbers: z.number().int(),
          minSpecial: z.number().int(),
        })
        .optional(),
      stale: z.literal(true).optional(),
    }),
  }),
};
