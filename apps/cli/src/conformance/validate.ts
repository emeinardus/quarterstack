// SPDX-License-Identifier: AGPL-3.0-only
/** Checks a value against the small part of JSON Schema the generated contract uses. */
export interface Schema {
  type?: string;
  enum?: unknown[];
  anyOf?: Schema[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  additionalProperties?: Schema;
  format?: string;
}

const kindOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

/** Problems found, each as "path: what is wrong". Unknown extra fields are allowed. */
export function violations(schema: Schema, value: unknown, at = "$"): string[] {
  if (schema.anyOf) {
    const tries = schema.anyOf.map((s) => violations(s, value, at));
    if (tries.some((t) => t.length === 0)) return [];
    // Report the alternative of the same kind, if there is one.
    const same = schema.anyOf.findIndex((s) => s.type === kindOf(value));
    return tries[same >= 0 ? same : 0]!;
  }
  if (!schema.type) return [];
  if (kindOf(value) !== schema.type) return [`${at}: expected ${schema.type}, got ${kindOf(value)}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`];
  if (schema.format === "date-time" && Number.isNaN(Date.parse(value as string))) return [`${at}: not a date and time`];
  if (schema.type === "array" && schema.items) return (value as unknown[]).flatMap((v, i) => violations(schema.items!, v, `${at}[${i}]`));
  if (schema.type !== "object") return [];
  const record = value as Record<string, unknown>;
  const out = (schema.required ?? []).filter((k) => !(k in record)).map((k) => `${at}.${k}: missing`);
  for (const [key, v] of Object.entries(record)) {
    const s = schema.properties?.[key] ?? schema.additionalProperties;
    if (s) out.push(...violations(s, v, `${at}.${key}`));
  }
  return out;
}
