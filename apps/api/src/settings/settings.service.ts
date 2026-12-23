// SPDX-License-Identifier: AGPL-3.0-only
import { chmodSync, existsSync, readFileSync, renameSync, statSync, writeFileSync, accessSync, constants } from "node:fs";
import { dirname, join } from "node:path";
import { CONFIG_DOCS, GROUP_TITLES, loadConfig, parseEnvFile, SECRET_KEYS, updateEnvFile, type ConfigGroup, type EnvMap, type ValueSource } from "@quarterstack/config";
import { DomainError, ulid, type PublicUser } from "@quarterstack/core";
import type { Db } from "@quarterstack/db";

/** Keys that are never changed from the browser: losing them locks people out or makes stored tokens unreadable, or they name code the server runs. */
export const LOCKED_KEYS = new Set(["QS_PLUGINS", "REVIEW_CLAUDE_BIN", "DATABASE_URL", "SESSION_SECRET", "ENCRYPTION_KEY", "ENCRYPTION_KEY_PREVIOUS"]);

export type SettingState = "editable" | "locked" | "platform" | "planned";

export interface SettingView {
  key: string;
  group: ConfigGroup;
  secret: boolean;
  state: SettingState;
  /** Where the running value comes from: the file this page writes, or something the platform owns. */
  source: ValueSource;
  /** Only for keys that are not secret. A secret is reported as set or not, never as a value. */
  value: string | null;
  isSet: boolean;
  example: string | null;
  description: { de: string; en: string };
  /** The saved value differs from what the running process started with. */
  pendingRestart: boolean;
}

export interface SettingsOverview {
  /** False on serverless platforms or when the file cannot be written: the page only shows. */
  writable: boolean;
  reason: string | null;
  /** True when a process manager brings the server back after it exits. */
  canRestart: boolean;
  restartPending: boolean;
  groups: { id: ConfigGroup; title: { de: string; en: string } }[];
  items: SettingView[];
  history: { key: string; action: string; at: string; by: string | null }[];
}

export interface SettingsChange {
  set?: Record<string, string>;
  clear?: string[];
}

const GROUP_ORDER: ConfigGroup[] = ["signin", "github", "operations", "drivers", "reviews", "required"];

/**
 * Reads and writes the instance configuration file for people with the admin role.
 * Values are validated as a whole before anything is written; secrets are never returned, and the audit trail
 * records which key changed and who changed it, never the value.
 */
export class SettingsService {
  /** What the file said when the process started: the values the running instance uses. */
  private readonly started: EnvMap;

  constructor(
    private readonly db: Db,
    private readonly envFile: string,
    private readonly options: { platformOwnsEnv: boolean; supervised: boolean; env?: NodeJS.ProcessEnv },
  ) {
    this.started = this.readFile();
  }

  private get env() {
    return this.options.env ?? process.env;
  }

  private readFile(): EnvMap {
    try {
      return existsSync(this.envFile) ? parseEnvFile(readFileSync(this.envFile, "utf8")) : {};
    } catch {
      return {};
    }
  }

  private writability(): { writable: boolean; reason: string | null } {
    if (this.options.platformOwnsEnv) return { writable: false, reason: "platform" };
    try {
      accessSync(existsSync(this.envFile) ? this.envFile : dirname(this.envFile), constants.W_OK);
      return { writable: true, reason: null };
    } catch {
      return { writable: false, reason: "file" };
    }
  }

  assertAdmin(user: PublicUser) {
    this.admin(user);
  }

  private admin(user: PublicUser) {
    if (user.role !== "admin") throw new DomainError("forbidden", "only admins can see and change the settings");
  }

  async overview(user: PublicUser): Promise<SettingsOverview> {
    this.admin(user);
    const loaded = loadConfig({ env: this.env, envFile: this.envFile });
    const sources = loaded.sources;
    const file = this.readFile();
    const { writable, reason } = this.writability();
    const items: SettingView[] = [];
    for (const [key, doc] of Object.entries(CONFIG_DOCS)) {
      const secret = doc.secret === true || SECRET_KEYS.has(key);
      const source: ValueSource = sources[key] ?? "default";
      const state: SettingState = doc.status === "planned" ? "planned" : LOCKED_KEYS.has(key) ? "locked" : source === "env" || source === "secret-file" ? "platform" : "editable";
      const raw = source === "file" || source === "default" ? file[key] : this.env[key];
      const isSet = (raw ?? "") !== "" || source === "secret-file";
      items.push({
        key,
        group: doc.group,
        secret,
        state,
        source,
        value: secret ? null : (raw ?? "") === "" ? null : raw!,
        isSet,
        example: doc.example ?? null,
        description: { de: doc.de, en: doc.en },
        pendingRestart: (file[key] ?? "") !== (this.started[key] ?? ""),
      });
    }
    const order = (g: ConfigGroup) => GROUP_ORDER.indexOf(g);
    items.sort((a, b) => order(a.group) - order(b.group));
    const rows = await this.db.kysely
      .selectFrom("config_audit")
      .leftJoin("users", "users.id", "config_audit.user_id")
      .select(["config_audit.key as key", "config_audit.action as action", "config_audit.created_at as at", "users.email as by"])
      .orderBy("config_audit.created_at", "desc")
      .orderBy("config_audit.id", "desc")
      .limit(50)
      .execute();
    return {
      writable,
      reason,
      canRestart: this.options.supervised && !this.options.platformOwnsEnv,
      restartPending: items.some((i) => i.pendingRestart),
      groups: GROUP_ORDER.map((id) => ({ id, title: GROUP_TITLES[id] })),
      items,
      history: rows.map((r) => ({ key: r.key, action: r.action, at: new Date(r.at).toISOString(), by: r.by ?? null })),
    };
  }

  /** Validates the file as it would be after the change and writes it only when the whole instance would still load. */
  async change(user: PublicUser, change: SettingsChange): Promise<{ changed: string[] }> {
    this.admin(user);
    const { writable, reason } = this.writability();
    if (!writable) throw new DomainError("conflict", reason === "platform" ? "this platform owns the environment; change the variables there" : "the configuration file cannot be written");
    const set = change.set ?? {};
    const clear = change.clear ?? [];
    const keys = [...Object.keys(set), ...clear];
    if (keys.length === 0) throw new DomainError("validation", "nothing to change");
    if (keys.length > 50 || new Set(keys).size !== keys.length) throw new DomainError("validation", "give each key once, at most 50");
    const current = loadConfig({ env: this.env, envFile: this.envFile });
    for (const key of keys) {
      const doc = CONFIG_DOCS[key];
      if (!doc) throw new DomainError("validation", `${key} is not a configuration key`);
      if (doc.status === "planned") throw new DomainError("validation", `${key} has no effect yet`);
      if (LOCKED_KEYS.has(key)) throw new DomainError("validation", `${key} cannot be changed here; see the documentation`);
      const source = current.sources[key];
      if (source === "env" || source === "secret-file") throw new DomainError("conflict", `${key} is set by the platform; change it there`);
    }
    for (const [key, value] of Object.entries(set)) {
      if (typeof value !== "string" || value.length > 8192 || /[\r\n\0]/.test(value)) throw new DomainError("validation", `the value of ${key} must be one line of text`);
      if (value.trim() === "") throw new DomainError("validation", `the value of ${key} is empty; use clear to remove it`);
    }

    const text = existsSync(this.envFile) ? readFileSync(this.envFile, "utf8") : "";
    const changes: EnvMap = {};
    for (const [key, value] of Object.entries(set)) changes[key] = value.trim();
    for (const key of clear) changes[key] = "";
    const next = updateEnvFile(text, changes);
    const checked = loadConfig({ env: this.env, envFile: this.envFile, readFile: (p) => (p === this.envFile ? next : readFileSync(p, "utf8")), fileExists: (p) => p === this.envFile || existsSync(p) });
    if (checked.status !== "ok") {
      // Messages name keys and rules, not values.
      const errors = "errors" in checked ? checked.errors : [];
      throw new DomainError("validation", `the configuration would not load: ${errors.map((e) => `${e.key}: ${e.message}`).join("; ")}`);
    }

    // Atomic replace, keeping the owner-only mode of the file.
    const mode = existsSync(this.envFile) ? statSync(this.envFile).mode & 0o777 : 0o600;
    const tmp = join(dirname(this.envFile), `.quarterstack.env.${process.pid}.tmp`);
    writeFileSync(tmp, next, { mode });
    chmodSync(tmp, mode);
    renameSync(tmp, this.envFile);

    const now = new Date();
    await this.db.kysely
      .insertInto("config_audit")
      .values(keys.map((key) => ({ id: ulid(), user_id: user.id, key, action: key in set ? "set" : "clear", created_at: this.db.ts(now) })))
      .execute();
    return { changed: keys };
  }

  assertCanRestart(user: PublicUser) {
    this.admin(user);
    if (this.options.platformOwnsEnv) throw new DomainError("conflict", "restart the instance on your platform");
    if (!this.options.supervised) throw new DomainError("conflict", "nothing would start the server again; restart it yourself (QS_SUPERVISED is off)");
  }
}
