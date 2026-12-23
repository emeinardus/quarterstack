// SPDX-License-Identifier: AGPL-3.0-only
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, renameSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { HttpException } from "@nestjs/common";
import { firstAccountCode } from "@quarterstack/core";
import { generateInstanceSecrets, generateSetupCode, generateVapidKeys, keepInstanceKeys, loadConfig, updateEnvFile } from "@quarterstack/config";
import { createDb, explainDatabaseError, isUnencryptedRemote, migrateToLatest } from "@quarterstack/db";

const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60_000;

export interface SetupInput {
  publicUrl: string;
  databaseUrl: string;
  github?: { mode: "oauth"; clientId: string; clientSecret: string } | { mode: "app"; clientId: string; clientSecret: string; appSlug?: string; webhookSecret?: string };
  mail?: { driver: "log" | "smtp" | "postmark" | "resend"; from?: string; smtpUrl?: string; apiKey?: string };
  claudeToken?: string;
  /** Switch on browser push; the VAPID keys are generated here. */
  push?: boolean;
  /** Sign-in methods; defaults to e-mail and password. */
  auth?: { methods: ("local" | "oidc" | "github")[]; oidc?: { issuer: string; clientId: string; clientSecret: string; displayName?: string } };
}

/**
 * Holds the one-time setup code and writes quarterstack.env when the wizard finishes.
 * The code is printed to the container log only; without it every setup call is rejected.
 */
export class SetupService {
  readonly code = generateSetupCode();
  private tokens = new Set<string>();
  private failures = 0;
  private lockedUntil = 0;
  private completed = false;
  private saving = false;

  constructor(
    private readonly envFile: string,
    private readonly now: () => number = Date.now,
  ) {}

  unlock(code: string): string {
    if (this.completed) throw new HttpException({ error: "Not Found" }, 404);
    if (this.now() < this.lockedUntil) throw new HttpException({ error: "Too Many Requests", message: "setup is locked for 15 minutes after 5 wrong codes" }, 429);
    const a = Buffer.from(normalise(code));
    const b = Buffer.from(normalise(this.code));
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      this.failures++;
      if (this.failures >= MAX_ATTEMPTS) {
        this.failures = 0;
        this.lockedUntil = this.now() + LOCK_MS;
      }
      throw new HttpException({ error: "Unauthorized", message: "wrong setup code" }, 401);
    }
    this.failures = 0;
    const token = randomBytes(32).toString("base64url");
    this.tokens.add(token);
    return token;
  }

  /** Where a SQLite file can live on this machine: next to the configuration file (/data in the Docker image). */
  get sqliteUrl(): string {
    return `sqlite://${resolve(dirname(this.envFile))}/quarterstack.db`;
  }

  assertToken(token: string | undefined) {
    if (this.completed) throw new HttpException({ error: "Not Found" }, 404);
    if (!token || !this.tokens.has(token)) throw new HttpException({ error: "Unauthorized", message: "unlock setup first" }, 401);
  }

  async testDatabase(url: string): Promise<{ ok: boolean; dialect?: string; error?: string; unencrypted?: boolean }> {
    try {
      const db = createDb(url);
      try {
        await migrateToLatest(db);
        return { ok: true, dialect: db.dialect, ...(isUnencryptedRemote(url) && { unencrypted: true }) };
      } finally {
        await db.close();
      }
    } catch (err) {
      return { ok: false, error: explainDatabaseError(err instanceof Error ? err.message : String(err)) };
    }
  }

  /** Saves at most once at a time: a second click must not write other keys than the first. */
  async complete(input: SetupInput): Promise<{ written: string[]; firstAccountCode: string | null }> {
    if (this.saving) throw new HttpException({ error: "Conflict", message: "the configuration is being saved already" }, 409);
    this.saving = true;
    try {
      return await this.save(input);
    } finally {
      this.saving = false;
    }
  }

  /** Validates the full configuration, tries the database, writes quarterstack.env atomically and returns the keys written (never values), and the code for the first account. */
  private async save(input: SetupInput): Promise<{ written: string[]; firstAccountCode: string | null }> {
    let values: Record<string, string> = {
      QS_PUBLIC_URL: input.publicUrl,
      DATABASE_URL: input.databaseUrl,
      ...generateInstanceSecrets(),
    };
    if (input.github) {
      values.GITHUB_AUTH_MODE = input.github.mode;
      values.GITHUB_CLIENT_ID = input.github.clientId;
      values.GITHUB_CLIENT_SECRET = input.github.clientSecret;
    }
    if (input.github?.mode === "app") {
      if (input.github.appSlug) values.GITHUB_APP_SLUG = input.github.appSlug;
      if (input.github.webhookSecret) values.GITHUB_WEBHOOK_SECRET = input.github.webhookSecret;
    }
    if (input.mail) {
      values.MAIL_DRIVER = input.mail.driver;
      if (input.mail.from) values.MAIL_FROM = input.mail.from;
      if (input.mail.smtpUrl) values.SMTP_URL = input.mail.smtpUrl;
      if (input.mail.apiKey) values.MAIL_API_KEY = input.mail.apiKey;
    }
    if (input.auth) {
      values.AUTH_METHODS = input.auth.methods.join(",");
      if (input.auth.oidc) {
        values.OIDC_ISSUER = input.auth.oidc.issuer;
        values.OIDC_CLIENT_ID = input.auth.oidc.clientId;
        values.OIDC_CLIENT_SECRET = input.auth.oidc.clientSecret;
        if (input.auth.oidc.displayName) values.OIDC_DISPLAY_NAME = input.auth.oidc.displayName;
      }
    }
    if (input.push === true) {
      values.WEB_PUSH = "on";
      Object.assign(values, generateVapidKeys());
    }
    if (input.claudeToken) {
      values.CLAUDE_CODE_OAUTH_TOKEN = input.claudeToken;
      values.REVIEW_RUNNER = "docker";
    }

    const exists = existsSync(this.envFile);
    const previous = exists ? readFileSync(this.envFile, "utf8") : "# Quarterstack configuration, written by the setup wizard.\n# The single place for this instance's secrets and URLs.\n\n";
    // Keys this instance has already stay: tokens in the database are encrypted with them.
    const before = loadConfig({ envFile: this.envFile });
    const elsewhere = Object.entries(before.sources).filter(([, from]) => from === "env" || from === "secret-file").map(([key]) => key);
    values = keepInstanceKeys(values, before.status === "setup" ? before.values : {}, elsewhere);
    const next = updateEnvFile(previous, values);

    // Checked as the next start will read it, together with what the file and the environment hold already.
    const checked = loadConfig({ envFile: this.envFile, readFile: (p) => (p === this.envFile ? next : readFileSync(p, "utf8")), fileExists: (p) => p === this.envFile || existsSync(p) });
    if (checked.status !== "ok") {
      const missing = checked.status === "setup" ? checked.missing.map((key) => `${key}: missing`) : [];
      throw new HttpException({ error: "Unprocessable Entity", message: [...missing, ...checked.errors.map((e) => `${e.key}: ${e.message}`)].join("; ") }, 422);
    }
    // Afterwards the wizard is gone, so an address the server cannot use would lock everybody out.
    const db = await this.testDatabase(checked.config.DATABASE_URL);
    if (!db.ok) throw new HttpException({ error: "Unprocessable Entity", message: `DATABASE_URL: ${db.error}` }, 422);

    if (exists) copyFileSync(this.envFile, this.envFile + ".bak");
    const tmp = `${this.envFile}.tmp-${process.pid}`;
    writeFileSync(tmp, next, { mode: 0o600 });
    renameSync(tmp, this.envFile);
    this.completed = true;
    this.tokens.clear();
    return { written: Object.keys(values), firstAccountCode: firstAccountCode(checked.config.SESSION_SECRET) };
  }
}

function normalise(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}
