// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Markdown notes, a task index for lists per project, and the portable full-text search index. */
export function notesSearch(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("notes")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("project_id", "text", (c) => c.references("projects.id").onDelete("set null"))
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("body", "text", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .execute();
      await db.schema.createIndex("notes_owner_project").on("notes").columns(["owner_id", "project_id"]).execute();
      await db.schema.createIndex("tasks_owner_project").on("tasks").columns(["owner_id", "project_id"]).execute();

      // `norm` is title + body in lower case (lower-cased in the application, so umlauts work on SQLite too).
      await db.schema
        .createTable("search_index")
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("kind", "text", (c) => c.notNull())
        .addColumn("ref_id", "text", (c) => c.notNull())
        .addColumn("project_id", "text")
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("title_norm", "text", (c) => c.notNull())
        .addColumn("body", "text", (c) => c.notNull())
        .addColumn("norm", "text", (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .addPrimaryKeyConstraint("search_index_pk", ["kind", "ref_id"])
        .execute();
      await db.schema.createIndex("search_index_owner").on("search_index").columns(["owner_id", "kind"]).execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("search_index").execute();
      await db.schema.dropIndex("tasks_owner_project").execute();
      await db.schema.dropTable("notes").execute();
    },
  };
}
