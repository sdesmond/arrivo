export type ByteRange =
  | { kind: "range"; start: number; end: number }
  | { kind: "unsatisfiable" }
  /** Not one well-formed `bytes` range: the whole file is sent. */
  | { kind: "ignore" };

/** Reads a `Range` header against a file of `size` bytes; `start` and `end` are inclusive. */
export function parseByteRange(header: string, size: number): ByteRange {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return { kind: "ignore" };
  const [, first, last] = match;

  if (first === "") {
    if (last === "") return { kind: "ignore" };
    const length = Number(last);
    if (length === 0 || size === 0) return { kind: "unsatisfiable" };
    return { kind: "range", start: Math.max(size - length, 0), end: size - 1 };
  }

  const start = Number(first);
  const end = last === "" ? Infinity : Number(last);
  if (end < start) return { kind: "ignore" };
  if (start >= size) return { kind: "unsatisfiable" };
  return { kind: "range", start, end: Math.min(end, size - 1) };
}
