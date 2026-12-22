// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { explainDatabaseError } from "./tls";
import { Kysely, PostgresDialect, sql, SqliteDialect } from "kysely";
import type { Database } from "./schema";

export type DialectName = "postgres" | "sqlite";

export interface Db {
  kysely: Kysely<Database>;
  dialect: DialectName;
  /** Converts a Date into the value the dialect stores. */
  ts(date: Date): Date | string;
  close(): Promise<void>;
}

/** Chooses the dialect from the URL scheme: postgres://, postgresql:// or sqlite://. */
export function createDb(url: string, options: { serverless?: boolean; onConnectionLost?: (err: Error) => void } = {}): Db {
  const scheme = url.slice(0, url.indexOf(":"));
  if (scheme === "postgres" || scheme === "postgresql") {
    // Loaded lazily so SQLite-only installs never need the pg driver at runtime.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as typeof import("pg");
    const pool = new Pool({
      // The driver treats "require" like "verify-full" already and warns about it on every start.
      connectionString: url.replace(/([?&]sslmode=)(require|prefer|verify-ca)\b(?!.*uselibpqcompat)/, "$1verify-full"),
      max: options.serverless ? 2 : 10,
      idleTimeoutMillis: options.serverless ? 5_000 : 30_000,
      keepAlive: true,
      connectionTimeoutMillis: 10_000,
      // Function platforms cut requests off without an answer; an error in time can at least be shown.
      ...(options.serverless && { query_timeout: 20_000 }),
    });
    // Databases restart, fail over or go to sleep. Without listeners a lost connection would end the process; the pool
    // opens a new one for the next query. The pool speaks for idle connections, the client for those in use.
    pool.on("error", (err) => options.onConnectionLost?.(err));
    pool.on("connect", (client) => client.on("error", () => undefined));
    const kysely = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
    return { kysely, dialect: "postgres", ts: (d) => d, close: () => kysely.destroy() };
  }
  if (scheme === "sqlite") {
    if (options.serverless) throw new Error("SQLite needs a persistent disk; use PostgreSQL (e.g. Neon) on serverless platforms");
    const file = sqlitePath(url);
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SQLite = require("better-sqlite3") as typeof import("better-sqlite3");
    const database = new SQLite(file);
    database.pragma("journal_mode = WAL");
    database.pragma("foreign_keys = ON");
    const kysely = new Kysely<Database>({ dialect: new SqliteDialect({ database }) });
    return { kysely, dialect: "sqlite", ts: (d) => d.toISOString(), close: () => kysely.destroy() };
  }
  throw new Error(`unsupported DATABASE_URL scheme "${scheme}" (use postgres:// or sqlite://)`);
}

/** Connects once and asks something harmless. Returns what is wrong, or null. */
export async function tryConnection(url: string, timeoutMs = 15_000): Promise<string | null> {
  const db = createDb(url);
  let timer: NodeJS.Timeout | undefined;
  try {
    const slow = new Promise<never>((_r, reject) => (timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs / 1000} seconds`)), timeoutMs)));
    await Promise.race([sql`select 1`.execute(db.kysely), slow]);
    return null;
  } catch (err) {
    return explainDatabaseError(err instanceof Error ? err.message || String((err as NodeJS.ErrnoException).code ?? err) : String(err));
  } finally {
    clearTimeout(timer);
    void db.close().catch(() => {});
  }
}

/** Whether an instance with accounts keeps its data in this database. False when that cannot be told. */
export async function holdsInstance(url: string): Promise<boolean> {
  const db = createDb(url, { serverless: true });
  try {
    return (await sql`select 1 from users limit 1`.execute(db.kysely)).rows.length > 0;
  } catch {
    return false;
  } finally {
    void db.close().catch(() => {});
  }
}

/** sqlite:///data/q.db -> /data/q.db, sqlite://./q.db -> ./q.db, sqlite::memory: -> :memory: */
export function sqlitePath(url: string): string {
  const rest = url.replace(/^sqlite:/, "");
  if (rest === ":memory:" || rest === "//:memory:") return ":memory:";
  if (rest.startsWith("///")) return rest.slice(2);
  if (rest.startsWith("//")) return rest.slice(2);
  return rest;
}

export function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}
