// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto";
import { copyFileSync, createReadStream, createWriteStream, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { stringify as stringifyYaml } from "yaml";
import { CONFIG_KEYS, generateInstanceSecrets, generateVapidKeys, loadConfig, maskValue, parseEnvFile, redactUrl, updateEnvFile, type LoadResult } from "@quarterstack/config";
import { AccountService, AesGcmCrypto, firstAccountCode, RESET_MINUTES, systemClock } from "@quarterstack/core";
import { createDb, exportLines, holdsInstance, importLines, migrateToLatest, migrationStatus, rotateKeys, SqlApiTokenRepository, SqlIdentityRepository, SqlPushSubscriptionRepository, SqlPasswordResetRepository, SqlSessionRepository, SqlUserRepository, TransferError, tryConnection } from "@quarterstack/db";
import { openWebspace } from "./deploy/frontends/webspace";
import { fetchRelease, WEB_BUNDLE } from "./deploy/release";
import { buildSite } from "./deploy/site";
import { apiUrl, frontendOf, parseSpec } from "./deploy/spec";
import { readHostKey, runOnce } from "./deploy/ssh";
import { keepWizard, usualFolder } from "./setup/folder";
import { setLang, t, type Lang } from "./setup/i18n";
import { ghProgram } from "./setup/repository";
import { terminalIo } from "./setup/terminal";
import { SetupAbort, type Fetch } from "./setup/types";
import { askLanguage, runWizard } from "./setup/wizard";

export interface Io {
  out(line: string): void;
  err(line: string): void;
}

const TEMPLATE = `# Quarterstack configuration
# The single place for this instance's secrets and URLs.
# Usually written by the setup wizard. Check with: qs config check --connect

QS_PUBLIC_URL=
DATABASE_URL=sqlite:///data/quarterstack.db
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

/** qs config init: creates quarterstack.env with random secrets; never overwrites an existing file. */
export function configInit(envFile: string, io: Io): number {
  if (existsSync(envFile)) {
    io.err(`${envFile} already exists, nothing changed.`);
    return 1;
  }
  writeFileSync(envFile, updateEnvFile(TEMPLATE, generateInstanceSecrets()), { mode: 0o600 });
  io.out(`Created ${envFile} with generated secrets (mode 600).`);
  io.out("Next: set QS_PUBLIC_URL and the GitHub client values, or start the server and use the setup wizard.");
  return 0;
}

/** qs user reset-link <email>: account recovery for whoever runs the instance, also without a mail server. */
export async function userResetLink(io: Io, email: string, load: () => LoadResult = () => loadConfig()): Promise<number> {
  const r = load();
  if (r.status !== "ok") {
    io.err("Configuration is incomplete or invalid; run `qs config check`.");
    return 1;
  }
  const db = createDb(r.config.DATABASE_URL);
  try {
    // Creating a link needs no password hashing.
    const unused = { hash: async () => "", verify: async () => false };
    const accounts = new AccountService(new SqlUserRepository(db), new SqlSessionRepository(db), new SqlPasswordResetRepository(db), unused, systemClock, { localEnabled: r.config.AUTH_METHODS.includes("local") }, { tokens: new SqlApiTokenRepository(db), identities: new SqlIdentityRepository(db), push: new SqlPushSubscriptionRepository(db) });
    const found = await accounts.createReset(email);
    if (!found) {
      io.err(r.config.AUTH_METHODS.includes("local") ? `There is no account for ${email}.` : "E-mail and password sign-in is disabled (AUTH_METHODS).");
      return 1;
    }
    const web = (r.config.CORS_ORIGINS.split(",")[0]?.trim() || r.config.QS_PUBLIC_URL).replace(/\/+$/, "");
    io.out(`Valid for ${RESET_MINUTES} minutes, works once. Give it only to the owner of the account:`);
    io.out(`${web}/reset?token=${found.token}`);
    return 0;
  } finally {
    await db.kysely.destroy();
  }
}

/** qs user first-code: what the first account needs, for platforms whose log is hard to reach. */
export function userFirstCode(io: Io, load: () => LoadResult = () => loadConfig()): number {
  const r = load();
  if (r.status !== "ok") {
    io.err("Configuration is incomplete or invalid; run `qs config check`.");
    return 1;
  }
  io.out(`Setup-Code: ${firstAccountCode(r.config.SESSION_SECRET)}`);
  io.out("Needed once, for the first account, which becomes admin. Keep it to yourself until that account exists.");
  return 0;
}

/** qs keys rotate: writes every stored token again with ENCRYPTION_KEY, reading with ENCRYPTION_KEY_PREVIOUS. */
export async function keysRotate(io: Io, load: () => LoadResult = () => loadConfig()): Promise<number> {
  const r = load();
  if (r.status !== "ok") {
    io.err("Configuration is incomplete or invalid; run `qs config check`.");
    return 1;
  }
  const c = r.config;
  if (!c.ENCRYPTION_KEY_PREVIOUS) {
    io.err("Nothing to do: set ENCRYPTION_KEY to the new key and ENCRYPTION_KEY_PREVIOUS to the old one first.");
    return 1;
  }
  const db = createDb(c.DATABASE_URL);
  try {
    await migrateToLatest(db);
    const result = await rotateKeys(db, new AesGcmCrypto(c.ENCRYPTION_KEY, 1, c.ENCRYPTION_KEY_PREVIOUS));
    io.out(`Re-encrypted ${result.rotated} value(s), ${result.alreadyCurrent} already used the current key.`);
    const unreadable = Object.entries(result.unreadable);
    if (unreadable.length) {
      for (const [table, n] of unreadable) io.err(`${n} value(s) in ${table} cannot be read with either key and were left as they are.`);
      io.err("Keep ENCRYPTION_KEY_PREVIOUS until you found the right key, or connect those accounts again.");
      return 1;
    }
    io.out("Now remove ENCRYPTION_KEY_PREVIOUS and restart the server.");
    return 0;
  } finally {
    await db.kysely.destroy();
  }
}

/** qs config check [--connect]: validates everything and optionally tests connections. Never prints secrets. */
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
  io.out(`✓ ${"QS_PUBLIC_URL".padEnd(24)} ${c.QS_PUBLIC_URL}`);
  io.out(`✓ ${"GITHUB_AUTH_MODE".padEnd(24)} ${c.GITHUB_AUTH_MODE}, client secret ${c.GITHUB_CLIENT_SECRET ? maskValue("GITHUB_CLIENT_SECRET", c.GITHUB_CLIENT_SECRET) : "not set"}`);
  io.out(`✓ ${"drivers".padEnd(24)} queue=${c.QUEUE_DRIVER} mail=${c.MAIL_DRIVER} storage=${c.STORAGE_DRIVER} reviews=${c.REVIEW_RUNNER}`);
  if (!connect) {
    io.out(`✓ ${"DATABASE_URL".padEnd(24)} ${redactUrl(c.DATABASE_URL)} (not tested, use --connect)`);
    io.out("Configuration is valid.");
    return 0;
  }
  let db: ReturnType<typeof createDb> | null = null;
  try {
    db = createDb(c.DATABASE_URL);
    const status = await migrationStatus(db);
    const pending = status.filter((m) => !m.executedAt).length;
    io.out(`✓ ${"DATABASE_URL".padEnd(24)} ${db.dialect}, reachable, ${pending === 0 ? "schema up to date" : `${pending} migration(s) pending`}`);
  } catch (err) {
    // The standalone qs.cjs carries no native SQLite driver; the instance itself has one.
    if ((err as NodeJS.ErrnoException).code === "MODULE_NOT_FOUND" && c.DATABASE_URL.startsWith("sqlite")) {
      io.out(`! ${"DATABASE_URL".padEnd(24)} SQLite, not tested here (the driver is part of the instance, not of this file)`);
      io.out("Configuration is valid.");
      return 0;
    }
    io.out(`✗ ${"DATABASE_URL".padEnd(24)} ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    await db?.close();
  }
  io.out("Configuration is valid and all tested connections work.");
  return 0;
}

export async function dbMigrate(io: Io): Promise<number> {
  const r = loadConfig();
  if (r.status !== "ok") {
    io.err("Configuration is incomplete or invalid; run `qs config check`.");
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

/** qs setup: the interactive wizard (see setup/wizard.ts). */
export async function setupInteractive(envFile: string, io: Io, options: { source?: string; lang?: Lang; folder?: string } = {}): Promise<number> {
  setLang(options.lang ?? "en");
  const terminal = terminalIo(() => t("Stopped. If you had not agreed yet, nothing was created.", "Abgebrochen. Falls du noch nicht zugestimmt hattest, wurde nichts angelegt."));
  // Inside the image, in a checkout or next to an instance, the configuration belongs there. Otherwise into the one folder.
  const here = !!process.env.QS_ENV_FILE || ["quarterstack.env", "compose.yaml", "pnpm-workspace.yaml"].some((f) => existsSync(f));
  const folder = resolve(options.folder ?? usualFolder());
  try {
    if (!options.lang) setLang(await askLanguage(terminal));
    const result = await runWizard({
      io: terminal,
      fetch: globalThis.fetch as unknown as Fetch,
      gh: ghProgram,
      ssh: { readHostKey, run: runOnce, openWebspace: (spec, secrets) => openWebspace(spec as Parameters<typeof openWebspace>[0], secrets) },
      tryDatabase: tryConnection,
      holdsInstance,
      folder,
      ...(here && { envFile }),
      source: options.source,
      uploadHere: async ({ answer, version, frontend, backend, secrets }, out) => {
        const release = await fetchRelease(answer.source, version, { http: globalThis.fetch, token: answer.readToken });
        const spec = parseSpec(stringifyYaml({ version, frontend, backend }));
        const place = frontendOf(spec);
        await place.deploy!(buildSite(await release.bundle(WEB_BUNDLE), apiUrl(spec.backend.url), place.kind), { spec: spec.frontend, release: release.info, secrets, http: globalThis.fetch, out, wait: (ms) => new Promise((r) => setTimeout(r, ms)) });
      },
    });
    const starter = keepWizard(folder);
    if (starter) terminal.out(t(`To run this setup again, open ${starter}. You can delete the qs.cjs you downloaded.`, `Um diese Einrichtung noch einmal zu starten, öffne ${starter}. Die heruntergeladene qs.cjs kannst du löschen.`), "help");
    if (result.way === "here" && here) return configCheck(io, true, () => loadConfig({ envFile }));
    return 0;
  } catch (err) {
    if (err instanceof SetupAbort) {
      io.err(err.message);
      return 1;
    }
    throw err;
  } finally {
    terminal.close();
  }
}

/**
 * qs setup --non-interactive: writes quarterstack.env from the environment variables of this process. Missing instance
 * secrets are generated, existing ones stay. Nothing is written unless an instance would start with the result.
 */
export function setupFromEnvironment(envFile: string, io: Io, env: NodeJS.ProcessEnv = process.env): number {
  const text = existsSync(envFile) ? readFileSync(envFile, "utf8") : "# Quarterstack configuration, written by qs setup --non-interactive\n";
  const file = parseEnvFile(text);
  const given: Record<string, string> = {};
  for (const key of CONFIG_KEYS) {
    if (key === "PORT") continue; // belongs to the process, the image sets it
    const path = env[`${key}_FILE`];
    if (env[key]) Object.assign(given, { [key]: env[key] }, file[`${key}_FILE`] && { [`${key}_FILE`]: "" });
    else if (path) Object.assign(given, { [`${key}_FILE`]: path }, file[key] && { [key]: "" });
  }
  const all: Record<string, string> = { ...file, ...given };
  const has = (key: string) => !!(all[key] || all[`${key}_FILE`]);
  const { GITHUB_WEBHOOK_SECRET, ...required } = generateInstanceSecrets();
  const generated = Object.entries({ ...required, ...(has("GITHUB_CLIENT_ID") && { GITHUB_WEBHOOK_SECRET: GITHUB_WEBHOOK_SECRET! }) }).filter(([k]) => !has(k));
  const next = updateEnvFile(text, { ...given, ...Object.fromEntries(generated) });
  const r = loadConfig({ env: {}, envFile, readFile: (p) => (p === envFile ? next : readFileSync(p, "utf8")), fileExists: (p) => p === envFile || existsSync(p) });
  if (r.status !== "ok") {
    if (r.status === "setup") for (const k of r.missing) io.err(`✗ ${k.padEnd(24)} missing: set it in the environment`);
    for (const e of r.errors) io.err(`✗ ${e.key.padEnd(24)} ${e.message}`);
    io.err("Nothing was written.");
    return 1;
  }
  if (existsSync(envFile)) copyFileSync(envFile, `${envFile}.bak`);
  writeFileSync(envFile, next, { mode: 0o600 });
  io.out(`Wrote ${envFile} (mode 600): ${[...Object.keys(given).filter((k) => given[k]), ...generated.map(([k]) => k)].sort().join(", ")}`);
  io.out(`The first account becomes admin and needs this Setup-Code: ${firstAccountCode(r.config.SESSION_SECRET)}`);
  io.out("If the instance runs already, restart it.");
  return 0;
}

/** qs vapid: prints a new VAPID key pair for web push, ready to paste into quarterstack.env. */
export function vapid(io: Io): number {
  const keys = generateVapidKeys();
  io.out("# Web push keys. Keep the private key secret; changing the keys later cancels all push subscriptions.");
  io.out("WEB_PUSH=on");
  io.out(`VAPID_PUBLIC_KEY=${keys.VAPID_PUBLIC_KEY}`);
  io.out(`VAPID_PRIVATE_KEY=${keys.VAPID_PRIVATE_KEY}`);
  return 0;
}

const keyFingerprint = (key: string) => createHash("sha256").update(key).digest("hex").slice(0, 8);

/**
 * qs db export: writes everything (except sessions) as one line-per-row JSON file with mode 600.
 * The file holds password hashes and encrypted tokens: treat it like quarterstack.env.
 */
export async function dbExport(io: Io, out: string, version: string, load: () => LoadResult = () => loadConfig()): Promise<number> {
  const r = load();
  if (r.status !== "ok") {
    io.err("Configuration is incomplete or invalid; run `qs config check`.");
    return 1;
  }
  if (existsSync(out)) {
    io.err(`${out} exists already; choose another name with --out.`);
    return 1;
  }
  const db = createDb(r.config.DATABASE_URL);
  try {
    await migrateToLatest(db);
    const stream = createWriteStream(out, { mode: 0o600, flags: "wx" });
    let rows = 0;
    for await (const line of exportLines(db, { version, keyFingerprint: keyFingerprint(r.config.ENCRYPTION_KEY) })) {
      if (!stream.write(line + "\n")) await new Promise<void>((res) => stream.once("drain", () => res()));
      rows++;
    }
    await new Promise<void>((res, rej) => stream.end((e?: Error | null) => (e ? rej(e) : res())));
    io.out(`Wrote ${rows - 1} rows to ${out} (mode 600). It contains password hashes and encrypted tokens: keep it as safe as quarterstack.env.`);
    return 0;
  } finally {
    await db.close();
  }
}

/** qs db import: loads an export into the (empty) database of the current configuration. */
export async function dbImport(io: Io, file: string, load: () => LoadResult = () => loadConfig()): Promise<number> {
  const r = load();
  if (r.status !== "ok") {
    io.err("Configuration is incomplete or invalid; run `qs config check`.");
    return 1;
  }
  if (!existsSync(file)) {
    io.err(`${file} does not exist.`);
    return 1;
  }
  const db = createDb(r.config.DATABASE_URL);
  try {
    await migrateToLatest(db);
    const lines = createInterface({ input: createReadStream(file, { encoding: "utf8" }), crlfDelay: Infinity });
    const result = await importLines(db, lines, { keyFingerprint: keyFingerprint(r.config.ENCRYPTION_KEY) });
    io.out(`Imported ${result.rows} rows into ${db.dialect}:`);
    for (const [table, n] of Object.entries(result.tables)) io.out(`  ${table.padEnd(26)} ${n}`);
    for (const w of result.warnings) io.out(`! ${w}`);
    io.out("Everybody signs in again (sessions are not moved).");
    return 0;
  } catch (err) {
    if (err instanceof TransferError) {
      io.err(`Nothing was imported: ${err.message}`);
      return 1;
    }
    throw err;
  } finally {
    await db.close();
  }
}
