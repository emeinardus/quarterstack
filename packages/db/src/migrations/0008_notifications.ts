// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Inbox, per-person switches per category and channel, and the log of e-mail attempts. */
export function notifications(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("notifications")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("category", "text", (c) => c.notNull())
        .addColumn("title", "text", (c) => c.notNull())
        .addColumn("body", "text", (c) => c.notNull())
        .addColumn("link", "text")
        .addColumn("dedup_key", "text", (c) => c.notNull())
        .addColumn("in_app", "integer", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("read_at", ts)
        .addUniqueConstraint("notifications_user_dedup", ["user_id", "dedup_key"])
        .execute();
      await db.schema.createIndex("notifications_user_created").on("notifications").columns(["user_id", "created_at"]).execute();

      await db.schema
        .createTable("notification_preferences")
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("category", "text", (c) => c.notNull())
        .addColumn("channel", "text", (c) => c.notNull())
        .addColumn("enabled", "integer", (c) => c.notNull())
        .addPrimaryKeyConstraint("notification_preferences_pk", ["user_id", "category", "channel"])
        .execute();

      await db.schema
        .createTable("email_deliveries")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("notification_id", "text", (c) => c.notNull().references("notifications.id").onDelete("cascade"))
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("status", "text", (c) => c.notNull())
        .addColumn("error", "text")
        .addColumn("created_at", ts, (c) => c.notNull())
        .execute();
      await db.schema.createIndex("email_deliveries_user_created").on("email_deliveries").columns(["user_id", "created_at"]).execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("email_deliveries").execute();
      await db.schema.dropTable("notification_preferences").execute();
      await db.schema.dropTable("notifications").execute();
    },
  };
}
