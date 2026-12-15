const MAX_CAUSE_DEPTH = 5;
const RETRYABLE_SQLSTATES: ReadonlySet<string> = new Set(["40P01", "40001"]);

/** Whether the error or one of its causes carries the SQLSTATE; drivers and Drizzle wrap the database error. */
export function hasSqlState(error: unknown, codes: ReadonlySet<string> | string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && typeof current === "object" && current !== null; depth++) {
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === "string" && (typeof codes === "string" ? code === codes : codes.has(code))) return true;
    current = cause;
  }
  return false;
}

/** A deadlock or serialization failure: nothing was written and the same request may succeed. */
export function isRetryableTransactionError(error: unknown): boolean {
  return hasSqlState(error, RETRYABLE_SQLSTATES);
}

/** A unique violation of the named constraint or index; another unique violation is a different failure. */
export function isUniqueViolationOn(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && typeof current === "object" && current !== null; depth++) {
    const {
      code,
      cause,
      constraint_name: name,
    } = current as { code?: unknown; cause?: unknown; constraint_name?: unknown };
    if (code === "23505" && name === constraint) return true;
    current = cause;
  }
  return false;
}
