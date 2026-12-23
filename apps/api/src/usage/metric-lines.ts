// SPDX-License-Identifier: AGPL-3.0-only
import type { UsageMetric } from "@quarterstack/core";

/** One line of the metrics field: `key | label | unit | source | limit`. Blank lines and lines starting with # are ignored. */
export interface MetricLine {
  key: string;
  label: string;
  unit: string;
  source: string;
  limit?: number;
}

const KEY = /^[a-z0-9][a-z0-9_.-]{0,59}$/;

export function parseMetricLines(text: string, sourceName: string): MetricLine[] {
  const out: MetricLine[] = [];
  const seen = new Set<string>();
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const parts = line.split("|").map((p) => p.trim());
    const where = `line ${i + 1}`;
    if (parts.length < 4 || parts.length > 5) throw new Error(`${where}: write key | label | unit | ${sourceName} | limit (limit is optional)`);
    const [key, label, unit, source, limitText] = parts as [string, string, string, string, string | undefined];
    if (!KEY.test(key)) throw new Error(`${where}: the key may use lowercase letters, digits, . _ - (at most 60 characters)`);
    if (seen.has(key)) throw new Error(`${where}: the key ${key} is used twice`);
    if (!label || label.length > 120) throw new Error(`${where}: the label must be 1 to 120 characters`);
    if (unit.length > 20) throw new Error(`${where}: the unit must be at most 20 characters`);
    if (!source) throw new Error(`${where}: the ${sourceName} is missing`);
    let limit: number | undefined;
    if (limitText) {
      limit = Number(limitText.replace(/,/g, "."));
      if (!Number.isFinite(limit) || limit <= 0) throw new Error(`${where}: the limit must be a number above 0`);
    }
    seen.add(key);
    out.push({ key, label, unit, source, ...(limit !== undefined ? { limit } : {}) });
  });
  if (out.length === 0) throw new Error("write at least one metric line");
  if (out.length > 50) throw new Error("at most 50 metrics");
  return out;
}

export const toMetric = (l: MetricLine, value: number): UsageMetric => ({ key: l.key, label: l.label, unit: l.unit, value, ...(l.limit !== undefined ? { limit: l.limit } : {}) });

/** Reads a number from parsed JSON by a path like `data.usage.bandwidth` or `items[0].used` (a leading `$.` is allowed). */
export function readPath(json: unknown, path: string): number {
  const segments = path.replace(/^\$\.?/, "").match(/[^.[\]]+|\[\d+\]/g);
  if (!segments) throw new Error(`the path "${path}" is empty`);
  let cur: unknown = json;
  for (const s of segments) {
    if (s.startsWith("[")) {
      const idx = Number(s.slice(1, -1));
      if (!Array.isArray(cur) || idx >= cur.length) throw new Error(`the path "${path}" does not exist in the answer`);
      cur = cur[idx];
    } else {
      if (s === "__proto__" || s === "constructor" || s === "prototype") throw new Error(`the path "${path}" is not allowed`);
      if (cur === null || typeof cur !== "object" || Array.isArray(cur) || !Object.prototype.hasOwnProperty.call(cur, s)) throw new Error(`the path "${path}" does not exist in the answer`);
      cur = (cur as Record<string, unknown>)[s];
    }
  }
  const n = typeof cur === "number" ? cur : typeof cur === "string" && cur.trim() !== "" ? Number(cur) : NaN;
  if (!Number.isFinite(n)) throw new Error(`the path "${path}" is not a number`);
  return n;
}
