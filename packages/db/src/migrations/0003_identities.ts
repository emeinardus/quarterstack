// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Links accounts to external sign-in providers (OIDC, GitHub, …). */
export function identities(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("identities")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("user_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("provider", "text", (c) => c.notNull())
        .addColumn("subject", "text", (c) => c.notNull())
        .addColumn("email", "text")
        .addColumn("created_at", ts, (c) => c.notNull())
        .addUniqueConstraint("identities_provider_subject", ["provider", "subject"])
        .execute();
    },
    async down(db: Kysely<unknown>) {
      await db.schema.dropTable("identities").execute();
    },
  };
}
