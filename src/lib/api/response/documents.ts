import "server-only";
import { z } from "zod";
import type { DocKind, Document } from "@/data/types";
import { defineResponse } from "./define-response";

/** A document as `dbDocToType` maps it; every endpoint that sends one sends this shape. */
export const documentResponse = defineResponse<Document>()("Document", {
  id: z.uuid(),
  version: z.number().int().min(1),
  name: z.string(),
  /** Stored as free text: fixtures and imports use values beyond the `DocKind` set, such as `link`. */
  kind: z.string() as z.ZodType<DocKind>,
  size: z.string().optional(),
  scope: z.enum(["trip", "event", "reservation"]),
  url: z.string().optional(),
  previewLines: z.array(z.strictObject({ text: z.string(), level: z.enum(["h", "m", "b", "sm", ""]) })).optional(),
  addedAt: z.iso.datetime(),
});
