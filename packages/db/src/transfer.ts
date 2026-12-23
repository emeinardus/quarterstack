// SPDX-License-Identifier: AGPL-3.0-only
import { sql, type Kysely } from "kysely";
import { migrationStatus } from "./migrate";
import type { Db } from "./connection";

/**
 * Tables in the order rows can be inserted (parents first). Every table of the schema must be here or in
 * SKIPPED_TABLES; a test compares this list with the real database, so a new table cannot be forgotten.
 */
export const TRANSFER_TABLES = [
  "users",
  "identities",
  "areas",
  "projects",
  "tasks",
  "notes",
  "note_links",
  "note_tags",
  "inbox_items",
  "bookmarks",
  "snippets",
  "search_index",
  "github_connections",
  "github_repositories",
  "github_pull_requests",
  "github_issues",
  "notifications",
  "notification_preferences",
  "email_deliveries",
  "focus_blocks",
  "held_mails",
  "push_subscriptions",
  "digest_settings",
  "digest_runs",
  "standup_days",
  "skills",
  "skill_versions",
  "skill_files",
  "skill_contents",
  "skill_projects",
  "skill_storages",
  "api_tokens",
  "cloud_accounts",
  "cloud_snapshots",
  "cloud_warnings",
  "release_actions",
  "review_rules",
  "review_runs",
  "config_audit",
] as const;

/** Not exported: sessions end with the move (everybody signs in again). */
export const SKIPPED_TABLES = ["sessions", "password_resets"] as const;

export const EXPORT_FORMAT = 1;

export interface ExportHeader {
  qs: "export";
  format: number;
  /** Quarterstack version that wrote the file. */
  version: string;
  createdAt: string;
  dialect: "postgres" | "sqlite";
  /** Names of the applied migrations; an import needs the identical list. */
  migrations: string[];
  /** Fingerprint of ENCRYPTION_KEY, to warn when stored tokens cannot be decrypted after the move. Null when unknown. */
  keyFingerprint: string | null;
}

export interface ImportResult {
  tables: Record<string, number>;
  rows: number;
  warnings: string[];
}

export class TransferError extends Error {}

const BATCH = 100;
// Table and column names come from this list and from the file's rows; both are checked against the real schema before any use.
const IDENT = /^[a-z][a-z0-9_]*$/;

/** Names of the real tables (without the migration bookkeeping). */
export async function listTables(db: Db): Promise<string[]> {
  const rows =
    db.dialect === "sqlite"
      ? await sql<{ name: string }>`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`.execute(db.kysely)
      : await sql<{ name: string }>`select table_name as name from information_schema.tables where table_schema = current_schema() and table_type = 'BASE TABLE'`.execute(db.kysely);
  return rows.rows.map((r) => r.name).filter((n) => !n.startsWith("kysely_")).sort();
}

async function assertSchemaCovered(db: Db): Promise<void> {
  const known = new Set<string>([...TRANSFER_TABLES, ...SKIPPED_TABLES]);
  const unknown = (await listTables(db)).filter((t) => !known.has(t));
  if (unknown.length) throw new TransferError(`the database has tables that export does not know: ${unknown.join(", ")}`);
}

const jsonValue = (v: unknown): unknown => (v instanceof Date ? v.toISOString() : typeof v === "bigint" ? v.toString() : v);

/** Yields the export as lines of JSON: a header, then one line per row: `{"t": table, "r": row}`. */
export async function* exportLines(db: Db, meta: { version: string; keyFingerprint: string | null; now?: Date }): AsyncGenerator<string> {
  await assertSchemaCovered(db);
  const header: ExportHeader = {
    qs: "export",
    format: EXPORT_FORMAT,
    version: meta.version,
    createdAt: (meta.now ?? new Date()).toISOString(),
    dialect: db.dialect,
    migrations: (await migrationStatus(db)).filter((m) => m.executedAt).map((m) => m.name),
    keyFingerprint: meta.keyFingerprint,
  };
  yield JSON.stringify(header);
  // One transaction, so a running server cannot add a task between the tables whose project is not in the file.
  const begin = db.kysely.startTransaction();
  const trx = await (db.dialect === "postgres" ? begin.setIsolationLevel("repeatable read") : begin).execute();
  try {
    for (const table of TRANSFER_TABLES) {
      const rows = await trx.selectFrom(table as never).selectAll().execute();
      for (const row of rows as Record<string, unknown>[]) {
        yield JSON.stringify({ t: table, r: Object.fromEntries(Object.entries(row).map(([k, v]) => [k, jsonValue(v)])) });
      }
    }
  } finally {
    await trx.rollback().execute(); // only read
  }
}

/** Reads an export and inserts it into an empty database of the same schema. All or nothing. */
export async function importLines(db: Db, lines: AsyncIterable<string> | Iterable<string>, meta: { keyFingerprint: string | null }): Promise<ImportResult> {
  await assertSchemaCovered(db);
  const iterator = (Symbol.asyncIterator in lines ? (lines as AsyncIterable<string>)[Symbol.asyncIterator]() : (lines as Iterable<string>)[Symbol.iterator]()) as AsyncIterator<string> | Iterator<string>;
  const first = await iterator.next();
  if (first.done) throw new TransferError("the file is empty");
  let header: ExportHeader;
  try {
    header = JSON.parse(first.value) as ExportHeader;
  } catch {
    throw new TransferError("this is not a Quarterstack export");
  }
  if (header?.qs !== "export") throw new TransferError("this is not a Quarterstack export");
  if (header.format !== EXPORT_FORMAT) throw new TransferError(`unsupported export format ${String(header.format)} (this version reads ${EXPORT_FORMAT})`);
  const mine = (await migrationStatus(db)).filter((m) => m.executedAt).map((m) => m.name);
  if (JSON.stringify(mine) !== JSON.stringify(header.migrations)) {
    throw new TransferError(
      `the database schema differs from the export (export: ${header.migrations.at(-1) ?? "none"}, here: ${mine.at(-1) ?? "none"}). Use the same Quarterstack version for export and import, then run qs db migrate.`,
    );
  }
  for (const table of TRANSFER_TABLES) {
    const n = await db.kysely.selectFrom(table as never).select((eb) => eb.fn.countAll().as("n")).executeTakeFirst();
    if (Number((n as { n: unknown } | undefined)?.n ?? 0) > 0) throw new TransferError(`the target database is not empty (table ${table}); import needs a fresh database`);
  }

  const warnings: string[] = [];
  if (header.keyFingerprint && meta.keyFingerprint && header.keyFingerprint !== meta.keyFingerprint) {
    warnings.push("ENCRYPTION_KEY differs from the instance that wrote the file: stored tokens (GitHub, cloud accounts, Claude) cannot be read. Connect them again, or use the old key.");
  }
  const allowed = new Set<string>(TRANSFER_TABLES);
  const columns = new Map<string, Set<string>>();
  const result: ImportResult = { tables: {}, rows: 0, warnings };

  await db.kysely.transaction().execute(async (trx) => {
    let table: string | null = null;
    let batch: Record<string, unknown>[] = [];
    let lastIndex = -1;
    const flush = async () => {
      if (table && batch.length) await trx.insertInto(table as never).values(batch as never).execute();
      batch = [];
    };
    let lineNo = 1;
    for (;;) {
      const next = await iterator.next();
      if (next.done) break;
      lineNo++;
      if (!next.value.trim()) continue;
      let item: { t?: unknown; r?: unknown };
      try {
        item = JSON.parse(next.value);
      } catch {
        throw new TransferError(`line ${lineNo} is not valid JSON`);
      }
      if (typeof item.t !== "string" || !allowed.has(item.t) || typeof item.r !== "object" || item.r === null || Array.isArray(item.r)) throw new TransferError(`line ${lineNo} is not a row of a known table`);
      const index = TRANSFER_TABLES.indexOf(item.t as never);
      if (index < lastIndex) throw new TransferError(`line ${lineNo}: tables are out of order`);
      lastIndex = index;
      if (item.t !== table) {
        await flush();
        table = item.t;
        if (!columns.has(table)) columns.set(table, await tableColumns(trx, db.dialect, table));
      }
      const known = columns.get(table)!;
      const row = item.r as Record<string, unknown>;
      for (const key of Object.keys(row)) if (!IDENT.test(key) || !known.has(key)) throw new TransferError(`line ${lineNo}: unknown column ${table}.${key.slice(0, 40)}`);
      // Rows of one table normally share their columns; a hand-made file may not, so such rows go into separate inserts.
      if (batch.length > 0 && Object.keys(batch[0]!).sort().join(",") !== Object.keys(row).sort().join(",")) await flush();
      batch.push(row);
      result.tables[table] = (result.tables[table] ?? 0) + 1;
      result.rows++;
      if (batch.length >= BATCH) await flush();
    }
    await flush();
  });
  return result;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function tableColumns(db: Kysely<any>, dialect: Db["dialect"], table: string): Promise<Set<string>> {
  if (!IDENT.test(table)) throw new TransferError("bad table name");
  const rows =
    dialect === "sqlite"
      ? await sql<{ name: string }>`select name from pragma_table_info(${table})`.execute(db)
      : await sql<{ name: string }>`select column_name as name from information_schema.columns where table_schema = current_schema() and table_name = ${table}`.execute(db);
  return new Set(rows.rows.map((r) => r.name));
}
