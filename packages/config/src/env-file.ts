// SPDX-License-Identifier: AGPL-3.0-only
// Minimal parser and writer for quarterdeck.env (dotenv syntax).

export type EnvMap = Record<string, string>;

const LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)?\s*$/;

export function parseEnvFile(text: string): EnvMap {
  const out: EnvMap = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const m = LINE.exec(raw);
    if (!m) continue;
    const key = m[1]!;
    let value = (m[2] ?? "").trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1);
    } else {
      // Strip trailing inline comments for unquoted values.
      const hash = value.search(/\s#/);
      if (hash >= 0) value = value.slice(0, hash).trim();
    }
    out[key] = value;
  }
  return out;
}

function quote(value: string): string {
  if (value === "") return "";
  if (/^[A-Za-z0-9_./:@+=,-]+$/.test(value)) return value;
  return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n") + '"';
}

/**
 * Updates keys in an existing env file text, keeping comments, order and unknown keys.
 * Keys that do not exist yet are appended at the end.
 */
export function updateEnvFile(text: string, changes: EnvMap): string {
  const pending = new Map(Object.entries(changes));
  const lines = text.split(/\r?\n/).map((raw) => {
    const m = LINE.exec(raw);
    if (!m || raw.trim().startsWith("#")) return raw;
    const key = m[1]!;
    if (!pending.has(key)) return raw;
    const value = pending.get(key)!;
    pending.delete(key);
    return `${key}=${quote(value)}`;
  });
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  for (const [key, value] of pending) lines.push(`${key}=${quote(value)}`);
  return lines.join("\n") + "\n";
}
