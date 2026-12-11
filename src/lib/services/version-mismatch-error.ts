/** The caller's `If-Match` version is not the stored row's; the transport layer maps it to 412 `version_mismatch`. */
export class VersionMismatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VersionMismatchError";
  }
}
