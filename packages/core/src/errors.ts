// SPDX-License-Identifier: AGPL-3.0-only

/** Domain errors carry a stable type that the HTTP layer maps to RFC 9457 problems. */
export class DomainError extends Error {
  constructor(
    readonly type: "not_found" | "validation" | "conflict" | "forbidden" | "upstream",
    message: string,
    readonly details: { field: string; message: string }[] = [],
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new DomainError("not_found", `${what} not found`);
export const invalid = (field: string, message: string) => new DomainError("validation", message, [{ field, message }]);
/** An outside service (GitHub, …) failed or refused. Maps to 502. */
export const upstream = (message: string) => new DomainError("upstream", message);
