// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, writeFileSync } from "node:fs";
import { generateInstanceSecrets, generateVapidKeys, loadConfig, maskValue, redactUrl, updateEnvFile, type LoadResult } from "@quarterdeck/config";
import { createDb, migrateToLatest, migrationStatus } from "@quarterdeck/db";
import { terminalPrompt } from "./setup/terminal";
import { SetupAbort, type Fetch } from "./setup/types";
import { runWizard } from "./setup/wizard";

export interface Io {
  out(line: string): void;
  err(line: string): void;
}

const TEMPLATE = `# Quarterdeck configuration
# The single place for this instance's secrets and URLs.
# Usually written by the setup wizard. Check with: qd config check --connect

QD_PUBLIC_URL=
DATABASE_URL=sqlite:///data/quarterdeck.db
SESSION_SECRET=
ENCRYPTION_KEY=
GITHUB_AUTH_MODE=oauth
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GITHUB_WEBHOOK_SECRET=

QUEUE_DRIVER=database
MAIL_DRIVER=log
STORAGE_DRIVER=local
REVIEW_RUNNER=off
SIGNUP_MODE=first-user
`;

/** qd config init: creates quarterdeck.env with random secrets; never overwrites an existing file. */
export function configInit(envFile: string, io: Io): number {
  if (existsSync(envFile)) {
    io.err(`${envFile} already exists, nothing changed.`);
    return 1;
  }
  writeFileSync(envFile, updateEnvFile(TEMPLATE, generateInstanceSecrets()), { mode: 0o600 });
  io.out(`Created ${envFile} with generated secrets (mode 600).`);
  io.out("Next: set QD_PUBLIC_URL and the GitHub client values, or start the server and use the setup wizard.");
  return 0;
}

/** qd config check [--connect]: validates everything and optionally tests connections. Never prints secrets. */
export async function configCheck(io: Io, connect: boolean, load: () => LoadResult = () => loadConfig()): Promise<number> {
  const r = load();
  for (const w of r.warnings) io.out(`! ${w.key.padEnd(24)} ${w.message}`);
  if (r.status === "setup") {
    for (const k of r.missing) io.out(`✗ ${k.padEnd(24)} missing`);
    for (const e of r.errors) io.out(`✗ ${e.key.padEnd(24)} ${e.message}`);
    io.out(`${r.missing.length} required value(s) missing: the server will start in setup mode.`);
    return 1;
  }
  if (r.status === "invalid") {
    for (const e of r.errors) io.out(`✗ ${e.key.padEnd(24)} ${e.message}`);
    io.out(`${r.errors.length} error(s). The server only starts once they are fixed.`);
    return 1;
  }
  const c = r.config;
  io.out(`✓ ${"QD_PUBLIC_URL".padEnd(24)} ${c.QD_PUBLIC_URL}`);
  io.out(`✓ ${"GITHUB_AUTH_MODE".padEnd(24)} ${c.GITHUB_AUTH_MODE}, client secret ${maskValue("GITHUB_CLIENT_SECRET", c.GITHUB_CLIENT_SECRET)}`);
  io.out(`✓ ${"drivers".padEnd(24)} queue=${c.QUEUE_DRIVER} mail=${c.MAIL_DRIVER} storage=${c.STORAGE_DRIVER} reviews=${c.REVIEW_RUNNER}`);
  if (!connect) {
    io.out(`✓ ${"DATABASE_URL".padEnd(24)} ${redactUrl(c.DATABASE_URL)} (not tested, use --connect)`);
    io.out("Configuration is valid.");
    return 0;
  }
  const db = createDb(c.DATABASE_URL);
  try {
    const status = await migrationStatus(db);
    const pending = status.filter((m) => !m.executedAt).length;
    io.out(`✓ ${"DATABASE_URL".padEnd(24)} ${db.dialect}, reachable, ${pending === 0 ? "schema up to date" : `${pending} migration(s) pending`}`);
  } catch (err) {
    io.out(`✗ ${"DATABASE_URL".padEnd(24)} ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    await db.close();
  }
  io.out("Configuration is valid and all tested connections work.");
  return 0;
}

export async function dbMigrate(io: Io): Promise<number> {
  const r = loadConfig();
  if (r.status !== "ok") {
    io.err("Configuration is incomplete or invalid; run `qd config check`.");
    return 1;
  }
  const db = createDb(r.config.DATABASE_URL);
  try {
    const result = await migrateToLatest(db);
    const applied = (result.results ?? []).filter((x) => x.status === "Success");
    io.out(applied.length ? `Applied ${applied.map((a) => a.migrationName).join(", ")}.` : "Schema already up to date.");
    return 0;
  } finally {
    await db.close();
  }
}

/** qd setup: the interactive wizard (see setup/wizard.ts). */
export async function setupInteractive(envFile: string, io: Io): Promise<number> {
  const prompt = terminalPrompt();
  try {
    const result = await runWizard({ prompt, fetch: globalThis.fetch as unknown as Fetch, envFile });
    if (result.target.id === "server") return configCheck(io, true, () => loadConfig({ envFile }));
    return 0;
  } catch (err) {
    if (err instanceof SetupAbort) {
      io.err(err.message);
      return 1;
    }
    throw err;
  } finally {
    prompt.close();
  }
}

/** qd vapid: prints a new VAPID key pair for web push, ready to paste into quarterdeck.env. */
export function vapid(io: Io): number {
  const keys = generateVapidKeys();
  io.out("# Web push keys. Keep the private key secret; changing the keys later cancels all push subscriptions.");
  io.out("WEB_PUSH=on");
  io.out(`VAPID_PUBLIC_KEY=${keys.VAPID_PUBLIC_KEY}`);
  io.out(`VAPID_PRIVATE_KEY=${keys.VAPID_PRIVATE_KEY}`);
  return 0;
}
