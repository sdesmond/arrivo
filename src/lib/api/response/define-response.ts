import "server-only";
import { z } from "zod";

/** Marks a type field the endpoint never sends, so leaving it out of a response schema is deliberate. */
export const OMIT = "omit" as const;

/** A named response schema for a result type. Server-only: never import it from a contract or client code. */
export interface ResponseSchema<Result> {
  readonly name: string;
  readonly schema: z.ZodType;
  /** Type-only marker; never set. */
  readonly result?: Result;
}

/** Every field of the type needs a schema or `OMIT`, so a field added to the type fails to compile here. */
type Fields<Result> = { [Key in keyof Result & string]: z.ZodType<Result[Key]> | typeof OMIT };

export function defineResponse<Result>() {
  return (name: string, fields: Fields<Result>): ResponseSchema<Result> => {
    const shape: Record<string, z.ZodType> = {};
    for (const [key, field] of Object.entries(fields as Record<string, z.ZodType | typeof OMIT>)) {
      if (field !== OMIT) shape[key] = field;
    }
    return { name, schema: z.strictObject(shape) };
  };
}

/** A body that does not match its schema. Carries the endpoint and field paths only, never a value. */
export class ResponseSchemaError extends Error {
  constructor(
    readonly endpoint: string,
    readonly paths: string[]
  ) {
    super(`The response of ${endpoint} does not match its schema.`);
    this.name = "ResponseSchemaError";
  }
}

/** Checks run in unit tests and the E2E build; in production the body is sent unchecked. */
export function responseChecksEnabled(): boolean {
  return process.env.NODE_ENV === "test" || process.env.E2E_MODE === "true";
}

/** Throws `ResponseSchemaError` when the serialized body does not match; does nothing when checks are off. */
export function checkResponse(response: ResponseSchema<unknown>, body: unknown, endpoint: string): void {
  if (!responseChecksEnabled()) return;
  const result = response.schema.safeParse(JSON.parse(JSON.stringify(body) ?? "null"));
  if (result.success) return;
  const paths = result.error.issues.flatMap((issue) =>
    issue.code === "unrecognized_keys"
      ? issue.keys.map((key) => [...issue.path, key].join("."))
      : [issue.path.join(".") || "(body)"]
  );
  console.error(`[api] Response of ${endpoint} does not match ${response.name}: ${paths.join(", ")}`);
  throw new ResponseSchemaError(endpoint, paths);
}
