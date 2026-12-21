// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import { sql } from "kysely";
import type { DialectName } from "../connection";

/** When a webhook last arrived for a tracked repository (shows whether the webhook is set up correctly). */
export function githubWebhooks(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await sql`alter table github_repositories add column webhook_at ${sql.raw(ts)}`.execute(db);
      // Webhooks find tracked repositories by GitHub's id, from everyone who tracks it.
      await db.schema.createIndex("github_repositories_github_id").on("github_repositories").column("github_id").execute();
    },
  };
}
