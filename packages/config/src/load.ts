// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync, existsSync } from "node:fs";
import { configSchema, REQUIRED_KEYS, type QuarterstackConfig } from "./schema";
import { parseEnvFile, type EnvMap } from "./env-file";
import { PROCESS_DOCS } from "./docs";

export type ValueSource = "default" | "file" | "secret-file" | "env";

export interface ConfigIssue {
  key: string;
  message: string;
}

export type LoadResult =
  | { status: "ok"; config: QuarterstackConfig; sources: Record<string, ValueSource>; warnings: ConfigIssue[]; envFile: string }
  | { status: "setup"; missing: string[]; errors: ConfigIssue[]; values: EnvMap; sources: Record<string, ValueSource>; warnings: ConfigIssue[]; envFile: string }
  | { status: "invalid"; errors: ConfigIssue[]; sources: Record<string, ValueSource>; warnings: ConfigIssue[]; envFile: string };

export interface LoadOptions {
  /** Process environment; defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** Path to quarterstack.env; defaults to QS_ENV_FILE or ./quarterstack.env. */
  envFile?: string;
  readFile?: (path: string) => string;
  fileExists?: (path: string) => boolean;
}

/** Every key of the configuration. */
export const CONFIG_KEYS: readonly string[] = Object.keys(configSchema._def.schema.shape);
const KNOWN_KEYS = new Set(CONFIG_KEYS);

/**
 * Loads the instance configuration.
 * Precedence (lowest to highest): schema defaults, quarterstack.env, X_FILE secrets, process environment.
 */
export function loadConfig(options: LoadOptions = {}): LoadResult {
  const env = options.env ?? process.env;
  const read = options.readFile ?? ((p: string) => readFileSync(p, "utf8"));
  const exists = options.fileExists ?? existsSync;
  const envFile = options.envFile ?? env.QS_ENV_FILE ?? "quarterstack.env";

  const errors: ConfigIssue[] = [];
  const warnings: ConfigIssue[] = [];
  const values: EnvMap = {};
  const sources: Record<string, ValueSource> = {};

  if (exists(envFile)) {
    const fromFile = parseEnvFile(read(envFile));
    for (const [k, v] of Object.entries(fromFile)) {
      if (v === "") continue;
      if (k.endsWith("_FILE") && KNOWN_KEYS.has(k.slice(0, -5))) continue; // handled below
      values[k] = v;
      sources[k] = "file";
    }
    collectSecretFiles(fromFile, "file");
  }

  collectSecretFiles(env as EnvMap, "env");

  for (const key of KNOWN_KEYS) {
    const v = env[key];
    if (v !== undefined && v !== "") {
      values[key] = v;
      sources[key] = "env";
    }
  }

  for (const k of Object.keys(env)) {
    if (k.startsWith("QS_") && !KNOWN_KEYS.has(k) && !(k in PROCESS_DOCS) && !k.endsWith("_FILE")) {
      warnings.push({ key: k, message: "unknown key, possibly a typo" });
    }
  }

  // Only keys known to the schema are validated; others (e.g. PATH) are ignored.
  const input: EnvMap = {};
  for (const key of KNOWN_KEYS) if (values[key] !== undefined) input[key] = values[key]!;

  const missing = REQUIRED_KEYS.filter((k) => input[k] === undefined);
  const parsed = configSchema.safeParse(input);

  if (parsed.success && errors.length === 0) {
    return { status: "ok", config: parsed.data, sources, warnings, envFile };
  }

  for (const issue of parsed.success ? [] : parsed.error.issues) {
    const key = String(issue.path[0] ?? "config");
    if ((missing as string[]).includes(key) && input[key] === undefined) continue;
    errors.push({ key, message: issue.message });
  }

  if (missing.length > 0) {
    return { status: "setup", missing, errors, values: input, sources, warnings, envFile };
  }
  return { status: "invalid", errors, sources, warnings, envFile };

  function collectSecretFiles(map: EnvMap, origin: "file" | "env") {
    for (const [k, path] of Object.entries(map)) {
      if (!k.endsWith("_FILE") || !path) continue;
      const key = k.slice(0, -5);
      if (!KNOWN_KEYS.has(key)) continue;
      if (map[key] !== undefined && map[key] !== "") {
        errors.push({ key, message: `${key} and ${k} are both set; use only one` });
        continue;
      }
      try {
        values[key] = read(path).trim();
        sources[key] = "secret-file";
        void origin;
      } catch {
        errors.push({ key, message: `${k} points to ${path}, which cannot be read` });
      }
    }
  }
}
