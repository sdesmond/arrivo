/** The caller's `If-Match` version is not the stored row's; the transport layer maps it to 412 `version_mismatch`. */
export class VersionMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VersionMismatchError";
  }
}

/** A client that sent `If-Match` read an older row; nothing is written. `noun` names the resource in the message. */
export function assertRowVersion(stored: number, expectedVersion: number | undefined, noun: string): void {
  if (expectedVersion !== undefined && stored !== expectedVersion)
    throw new VersionMismatchError(`This ${noun} changed since it was loaded.`);
}
