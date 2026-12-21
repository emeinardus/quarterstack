// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Browsers and devices that get web push messages. One row per person and push endpoint. */
export function pushSubscriptions(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("push_subscriptions")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("endpoint", "text", (c) => c.notNull())
        .addColumn("p256dh", "text", (c) => c.notNull())
        .addColumn("auth", "text", (c) => c.notNull())
        .addColumn("user_agent", "text")
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("last_success_at", ts)
        .addColumn("failures", "integer", (c) => c.notNull().defaultTo(0))
        .addUniqueConstraint("push_subscriptions_user_endpoint", ["user_id", "endpoint"])
        .execute();
      await db.schema.createIndex("push_subscriptions_user").on("push_subscriptions").column("user_id").execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("push_subscriptions").execute();
    },
  };
}
