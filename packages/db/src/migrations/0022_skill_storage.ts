// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** The repository a person's skills live in, and the folder of each skill in it. */
export function skillStorage(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable("skills").addColumn("repo_path", "text").execute();
      await db.schema
        .createTable("skill_storages")
        .addColumn("owner_id", "text", (c) => c.primaryKey().references("users.id").onDelete("cascade"))
        .addColumn("provider", "text", (c) => c.notNull())
        .addColumn("connection_id", "text", (c) => c.notNull().references("github_connections.id").onDelete("cascade"))
        .addColumn("repo_id", "text", (c) => c.notNull())
        .addColumn("full_name", "text", (c) => c.notNull())
        .addColumn("branch", "text", (c) => c.notNull())
        .addColumn("private", "integer", (c) => c.notNull())
        .addColumn("url", "text", (c) => c.notNull())
        .addColumn("commit_sha", "text")
        .addColumn("checked_at", ts)
        .addColumn("error", "text")
        .addColumn("problems", "text", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .execute();
    },
  };
}
