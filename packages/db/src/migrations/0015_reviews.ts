// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Review rules (which pull requests are reviewed with which skill) and review runs (one review of one commit). */
export function reviews(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("review_rules")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("repo_pattern", "text", (c) => c.notNull())
        .addColumn("base_pattern", "text", (c) => c.notNull())
        .addColumn("skill_id", "text", (c) => c.references("skills.id").onDelete("set null"))
        .addColumn("active", "integer", (c) => c.notNull())
        .addColumn("auto_post", "integer", (c) => c.notNull())
        .addColumn("request_changes", "integer", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .execute();
      await db.schema.createIndex("review_rules_owner").on("review_rules").column("owner_id").execute();

      await db.schema
        .createTable("review_runs")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("repository_id", "text", (c) => c.notNull().references("github_repositories.id").onDelete("cascade"))
        .addColumn("repo_full_name", "text", (c) => c.notNull())
        .addColumn("pull_number", "integer", (c) => c.notNull())
        .addColumn("pull_title", "text", (c) => c.notNull())
        .addColumn("rule_id", "text", (c) => c.references("review_rules.id").onDelete("set null"))
        .addColumn("skill_id", "text")
        .addColumn("skill_name", "text")
        .addColumn("skill_version", "integer")
        .addColumn("head_sha", "text", (c) => c.notNull())
        .addColumn("base_ref", "text", (c) => c.notNull())
        .addColumn("status", "text", (c) => c.notNull())
        .addColumn("step", "text")
        .addColumn("error", "text")
        .addColumn("report_json", "text")
        .addColumn("commentable_json", "text")
        .addColumn("auto_post", "integer", (c) => c.notNull())
        .addColumn("request_changes", "integer", (c) => c.notNull())
        .addColumn("posted_event", "text")
        .addColumn("posted_url", "text")
        .addColumn("posted_comments", "integer")
        .addColumn("posted_at", ts)
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("started_at", ts)
        .addColumn("finished_at", ts)
        .execute();
      await db.schema.createIndex("review_runs_owner_created").on("review_runs").columns(["owner_id", "created_at"]).execute();
      await db.schema.createIndex("review_runs_pull").on("review_runs").columns(["repository_id", "pull_number", "head_sha"]).execute();
      await db.schema.createIndex("review_runs_status").on("review_runs").column("status").execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("review_runs").execute();
      await db.schema.dropTable("review_rules").execute();
    },
  };
}
