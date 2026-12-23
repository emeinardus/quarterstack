// SPDX-License-Identifier: AGPL-3.0-only
import { Migrator, sql, type Migration, type MigrationProvider, type MigrationResult, type MigrationResultSet } from "kysely";
import type { Db } from "./connection";
import { init } from "./migrations/0001_init";
import { areas } from "./migrations/0002_areas";
import { identities } from "./migrations/0003_identities";
import { notesSearch } from "./migrations/0004_notes_search";
import { github } from "./migrations/0005_github";
import { githubData } from "./migrations/0006_github_data";
import { githubWebhooks } from "./migrations/0007_github_webhooks";
import { notifications } from "./migrations/0008_notifications";
import { digest } from "./migrations/0009_digest";
import { knowledge } from "./migrations/0010_knowledge";
import { skills } from "./migrations/0011_skills";
import { apiTokens } from "./migrations/0012_api_tokens";
import { cloudAccounts } from "./migrations/0013_cloud_accounts";
import { releaseActions } from "./migrations/0014_release_actions";
import { reviews } from "./migrations/0015_reviews";
import { pushSubscriptions } from "./migrations/0016_push_subscriptions";
import { account } from "./migrations/0017_account";
import { reviewRequests } from "./migrations/0018_review_requests";
import { githubRefresh } from "./migrations/0019_github_refresh";
import { dailyWork } from "./migrations/0020_daily_work";
import { accountSafety } from "./migrations/0021_account_safety";
import { standupDays } from "./migrations/0023_standup_days";
import { skillStorage } from "./migrations/0022_skill_storage";

/** Migrations live in code (not on disk) so the compiled bundle and the Docker image stay self-contained. */
function provider(db: Db): MigrationProvider {
  return {
    async getMigrations(): Promise<Record<string, Migration>> {
      return {
        "0001_init": init(db.dialect),
        "0002_areas": areas(db.dialect),
        "0003_identities": identities(db.dialect),
        "0004_notes_search": notesSearch(db.dialect),
        "0005_github": github(db.dialect),
        "0006_github_data": githubData(db.dialect),
        "0007_github_webhooks": githubWebhooks(db.dialect),
        "0008_notifications": notifications(db.dialect),
        "0009_digest": digest(db.dialect),
        "0010_knowledge": knowledge(db.dialect),
        "0011_skills": skills(db.dialect),
        "0012_api_tokens": apiTokens(db.dialect),
        "0013_cloud_accounts": cloudAccounts(db.dialect),
        "0014_release_actions": releaseActions(db.dialect),
        "0015_reviews": reviews(db.dialect),
        "0016_push_subscriptions": pushSubscriptions(db.dialect),
        "0017_account": account(db.dialect),
        "0018_review_requests": reviewRequests(),
        "0019_github_refresh": githubRefresh(),
        "0020_daily_work": dailyWork(db.dialect),
        "0021_account_safety": accountSafety(db.dialect),
        "0022_skill_storage": skillStorage(db.dialect),
        "0023_standup_days": standupDays(db.dialect),
      };
    },
  };
}

export async function migrateToLatest(db: Db): Promise<MigrationResultSet> {
  if (db.dialect === "postgres") return migratePostgres(db);
  const migrator = new Migrator({ db: db.kysely, provider: provider(db) });
  const result = await migrator.migrateToLatest();
  if (result.error) throw result.error;
  return result;
}

/**
 * Kysely's own migrator locks for the whole database session. Behind a connection pooler (PgBouncer, Neon, Supabase)
 * every statement may run in another session, so that lock can stay behind and block every later start. This one
 * works in one transaction, and only when there is something to do. Tables and format are Kysely's.
 */
async function migratePostgres(db: Db): Promise<MigrationResultSet> {
  const all = Object.entries(await provider(db).getMigrations());
  const applied = await appliedOnPostgres(db);
  const unknown = [...applied].filter((name) => !all.some(([n]) => n === name));
  if (unknown.length) throw new Error(`The database was used by a newer version of Quarterstack (${unknown.at(-1)}). Use that version or restore a backup from before.`);
  if (all.every(([name]) => applied.has(name))) return { results: [] };

  const results: MigrationResult[] = [];
  await db.kysely.transaction().execute(async (trx) => {
    // An instance that is stopped in the middle must not block the others for long.
    await sql`set local idle_in_transaction_session_timeout = '20s'`.execute(trx);
    await sql`set local lock_timeout = '20s'`.execute(trx);
    await sql`select pg_advisory_xact_lock(hashtext('quarterstack:migrate'))`.execute(trx);
    await sql`create table if not exists kysely_migration (name varchar(255) not null primary key, timestamp varchar(255) not null)`.execute(trx);
    await sql`create table if not exists kysely_migration_lock (id varchar(255) not null primary key, is_locked integer not null default 0)`.execute(trx);
    await sql`insert into kysely_migration_lock (id, is_locked) values ('migration_lock', 0) on conflict do nothing`.execute(trx);
    const { rows } = await sql<{ name: string }>`select name from kysely_migration`.execute(trx);
    const done = new Set(rows.map((r) => r.name)); // somebody else may have been first
    for (const [name, migration] of all) {
      if (done.has(name)) continue;
      await migration.up(trx);
      await sql`insert into kysely_migration (name, timestamp) values (${name}, ${new Date().toISOString()})`.execute(trx);
      results.push({ migrationName: name, direction: "Up", status: "Success" });
    }
  });
  return { results };
}

async function appliedOnPostgres(db: Db): Promise<Set<string>> {
  try {
    const { rows } = await sql<{ name: string }>`select name from kysely_migration`.execute(db.kysely);
    return new Set(rows.map((r) => r.name));
  } catch (err) {
    if ((err as { code?: string }).code === "42P01") return new Set(); // no such table: a new database
    throw err;
  }
}

export async function migrationStatus(db: Db): Promise<{ name: string; executedAt: Date | null }[]> {
  const migrator = new Migrator({ db: db.kysely, provider: provider(db) });
  const list = await migrator.getMigrations();
  return list.map((m) => ({ name: m.name, executedAt: m.executedAt ?? null }));
}
