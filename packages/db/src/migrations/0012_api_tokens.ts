// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Personal access tokens for the command line and other programs. Only hashes are stored. */
export function apiTokens(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("api_tokens")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("scope", "text", (c) => c.notNull())
        .addColumn("prefix", "text", (c) => c.notNull())
        .addColumn("token_hash", "text", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("last_used_at", ts)
        .addColumn("expires_at", ts)
        .execute();
      await db.schema.createIndex("api_tokens_hash").on("api_tokens").column("token_hash").unique().execute();
      await db.schema.createIndex("api_tokens_owner").on("api_tokens").column("owner_id").execute();
    },
  };
}
