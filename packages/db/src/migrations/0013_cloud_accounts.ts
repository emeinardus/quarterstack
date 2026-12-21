// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Cloud accounts for usage tracking: encrypted credentials, the latest snapshot, and warnings already sent. */
export function cloudAccounts(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema
        .createTable("cloud_accounts")
        .addColumn("id", "text", (c) => c.primaryKey())
        .addColumn("owner_id", "text", (c) => c.notNull().references("users.id").onDelete("cascade"))
        .addColumn("provider", "text", (c) => c.notNull())
        .addColumn("name", "text", (c) => c.notNull())
        .addColumn("area_id", "text", (c) => c.references("areas.id").onDelete("set null"))
        .addColumn("credentials_ciphertext", "text", (c) => c.notNull())
        .addColumn("credentials_nonce", "text", (c) => c.notNull())
        .addColumn("key_version", "integer", (c) => c.notNull())
        .addColumn("account_label", "text")
        .addColumn("plan", "text")
        .addColumn("limits_json", "text", (c) => c.notNull())
        .addColumn("period_start_day", "integer", (c) => c.notNull())
        .addColumn("enabled", "integer", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addColumn("updated_at", ts, (c) => c.notNull())
        .execute();
      await db.schema.createIndex("cloud_accounts_owner").on("cloud_accounts").column("owner_id").execute();
      await db.schema
        .createTable("cloud_snapshots")
        .addColumn("account_id", "text", (c) => c.primaryKey().references("cloud_accounts.id").onDelete("cascade"))
        .addColumn("attempted_at", ts, (c) => c.notNull())
        .addColumn("fetched_at", ts)
        .addColumn("period_from", ts)
        .addColumn("period_to", ts)
        .addColumn("approximate", "integer", (c) => c.notNull())
        .addColumn("metrics_json", "text", (c) => c.notNull())
        .addColumn("error", "text")
        .execute();
      await db.schema
        .createTable("cloud_warnings")
        .addColumn("account_id", "text", (c) => c.notNull().references("cloud_accounts.id").onDelete("cascade"))
        .addColumn("metric_key", "text", (c) => c.notNull())
        .addColumn("period_key", "text", (c) => c.notNull())
        .addColumn("level", "integer", (c) => c.notNull())
        .addColumn("created_at", ts, (c) => c.notNull())
        .addPrimaryKeyConstraint("cloud_warnings_pk", ["account_id", "metric_key", "period_key"])
        .execute();
    },
  };
}
