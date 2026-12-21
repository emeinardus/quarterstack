// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import { sql } from "kysely";
import type { DialectName } from "../connection";

/** Pull requests and issues copied from GitHub, plus the sync state of each tracked repository. */
export function githubData(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await sql`alter table github_repositories add column synced_at ${sql.raw(ts)}`.execute(db);
      await sql`alter table github_repositories add column sync_error text`.execute(db);

      // draft: 0 or 1; assignees and labels: JSON arrays as text (same on both databases)
      await db.schema
        .createTable("github_pull_requests")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("repository_id", "text", (c) => c.notNull().references("github_repositories.id").onDelete("cascade"))
        .addColumn("number", "integer", (c) => c.notNull())
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("author", "text")
        .addColumn("state", "text", (c) => c.notNull())
        .addColumn("draft", "integer", (c) => c.notNull())
        .addColumn("head_ref", "text", (c) => c.notNull())
        .addColumn("base_ref", "text", (c) => c.notNull())
        .addColumn("head_sha", "text", (c) => c.notNull())
        .addColumn("url", "text", (c) => c.notNull())
        .addColumn("assignees", "text", (c) => c.notNull())
        .addColumn("labels", "text", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .addColumn("closed_at", ts)
        .addColumn("merged_at", ts)
        .addUniqueConstraint("github_pull_requests_repo_number", ["repository_id", "number"])
        .execute();
      await db.schema.createIndex("github_pull_requests_state").on("github_pull_requests").columns(["repository_id", "state"]).execute();

      await db.schema
        .createTable("github_issues")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("repository_id", "text", (c) => c.notNull().references("github_repositories.id").onDelete("cascade"))
        .addColumn("number", "integer", (c) => c.notNull())
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("author", "text")
        .addColumn("state", "text", (c) => c.notNull())
        .addColumn("url", "text", (c) => c.notNull())
        .addColumn("assignees", "text", (c) => c.notNull())
        .addColumn("labels", "text", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .addColumn("closed_at", ts)
        .addUniqueConstraint("github_issues_repo_number", ["repository_id", "number"])
        .execute();
      await db.schema.createIndex("github_issues_state").on("github_issues").columns(["repository_id", "state"]).execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("github_issues").execute();
      await db.schema.dropTable("github_pull_requests").execute();
      await sql`alter table github_repositories drop column sync_error`.execute(db);
      await sql`alter table github_repositories drop column synced_at`.execute(db);
    },
  };
}
