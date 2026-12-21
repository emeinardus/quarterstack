// SPDX-License-Identifier: AGPL-3.0-only
import { invalid } from "../errors";

/** A real calendar date in YYYY-MM-DD form (rejects 2026-02-30). */
export function isoDate(field: string, value: string | null | undefined): void {
  if (value == null) return;
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw invalid(field, "must be a valid date (YYYY-MM-DD)");
}

export function text(field: string, value: string | null | undefined, max: number, required = false): void {
  if (value == null) {
    if (required) throw invalid(field, `${field} is required`);
    return;
  }
  if (required && value.trim().length === 0) throw invalid(field, `${field} is required`);
  if (value.length > max) throw invalid(field, `${field} must be at most ${max} characters`);
}
