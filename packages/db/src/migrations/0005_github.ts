// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Connected GitHub accounts (token encrypted) and the repositories a person chose to track. */
export function github(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("github_connections")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("github_user_id", "text", (c) => c.notNull())
        .addColumn("login", "text", (c) => c.notNull())
        .addColumn("scopes", "text", (c) => c.notNull())
        .addColumn("token_ciphertext", "text", (c) => c.notNull())
        .addColumn("token_nonce", "text", (c) => c.notNull())
        .addColumn("key_version", "integer", (c) => c.notNull())
        .addColumn("expires_at", ts)
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .addUniqueConstraint("github_connections_user_account", ["user_id", "github_user_id"])
        .execute();
      // is_private / archived: 0 or 1 (same on both databases)
      await db.schema
        .createTable("github_repositories")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("connection_id", "text", (c) => c.notNull().references("github_connections.id").onDelete("cascade"))
        .addColumn("github_id", "text", (c) => c.notNull())
        .addColumn("full_name", "text", (c) => c.notNull())
        .addColumn("owner_login", "text", (c) => c.notNull())
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("is_private", "integer", (c) => c.notNull())
        .addColumn("archived", "integer", (c) => c.notNull())
        .addColumn("default_branch", "text", (c) => c.notNull())
        .addColumn("project_id", "text", (c) => c.references("projects.id").onDelete("set null"))
        .addColumn("created_at", ts, (c) => c.notNull())
        .addUniqueConstraint("github_repositories_owner_repo", ["owner_id", "github_id"])
        .execute();
      await db.schema.createIndex("github_repositories_project").on("github_repositories").column("project_id").execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("github_repositories").execute();
      await db.schema.dropTable("github_connections").execute();
    },
  };
}
