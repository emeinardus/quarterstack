// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Idempotency keys of requests that change something on GitHub (creating or publishing a release). */
export function releaseActions(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("release_actions")
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("key", "text", (c) => c.notNull())
        .addColumn("scope", "text", (c) => c.notNull())
        .addColumn("status", "text", (c) => c.notNull())
        .addColumn("response", "text")
        .addColumn("created_at", ts, (c) => c.notNull())
        .addPrimaryKeyConstraint("release_actions_pk", ["owner_id", "key"])
        .execute();
      await db.schema.createIndex("release_actions_created").on("release_actions").column("created_at").execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("release_actions").execute();
    },
  };
}
