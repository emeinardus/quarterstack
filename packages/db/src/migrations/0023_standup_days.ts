// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** One saved summary per person and day, and whether somebody confirmed the time zone that decides what a day is. */
export function standupDays(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("standup_days")
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("local_date", "text", (c) => c.notNull())
        .addColumn("entries_json", "text", (c) => c.notNull())
        .addColumn("complete", "integer", (c) => c.notNull())
        .addColumn("saved_at", ts, (c) => c.notNull())
        .addPrimaryKeyConstraint("standup_days_pk", ["owner_id", "local_date"])
        .execute();
      await db.schema.alterTable("users").addColumn("timezone_confirmed", "integer", (c) => c.notNull().defaultTo(0)).execute();
    },
  };
}
