// SPDX-License-Identifier: AGPL-3.0-only
import { Migrator, type Migration, type MigrationProvider, type MigrationResultSet } from "kysely";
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
      };
    },
  };
}

export async function migrateToLatest(db: Db): Promise<MigrationResultSet> {
  const migrator = new Migrator({ db: db.kysely, provider: provider(db) });
  const result = await migrator.migrateToLatest();
  if (result.error) throw result.error;
  return result;
}

export async function migrationStatus(db: Db): Promise<{ name: string; executedAt: Date | null }[]> {
  const migrator = new Migrator({ db: db.kysely, provider: provider(db) });
  const list = await migrator.getMigrations();
  return list.map((m) => ({ name: m.name, executedAt: m.executedAt ?? null }));
}
