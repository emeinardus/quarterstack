// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Snippets, focus blocks and the e-mails held back during one. */
export function dailyWork(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("snippets")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("command", "text", (c) => c.notNull())
        .addColumn("project_id", "text", (c) => c.references("projects.id").onDelete("set null"))
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .execute();
      await db.schema.createIndex("snippets_owner").on("snippets").column("owner_id").execute();
      await db.schema
        .createTable("focus_blocks")
        .addColumn("user_id", "text", (c) => c.primaryKey().references("users.id").onDelete("cascade"))
        .addColumn("until_at", ts, (c) => c.notNull())
        .execute();
      await db.schema
        .createTable("held_mails")
        .addColumn("notification_id", "text", (c) => c.primaryKey().references("notifications.id").onDelete("cascade"))
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .execute();
    },
  };
}
