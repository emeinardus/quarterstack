// SPDX-License-Identifier: AGPL-3.0-only
import { DomainError } from "@quarterstack/core";
import type { z } from "zod";

/** Parses a request body; failures become a 422 problem with one entry per field. */
export function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body ?? {});
  if (r.success) return r.data;
  const details = r.error.issues.map((i) => ({ field: i.path.join(".") || "body", message: i.message }));
  throw new DomainError("validation", details[0]?.message ?? "invalid request", details);
}
