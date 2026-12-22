// SPDX-License-Identifier: AGPL-3.0-only
import { sql, type Kysely } from "kysely";
import type { DialectName } from "../connection";

/** Confirmed e-mail addresses, recently confirmed sessions, and whether a person can still see a tracked repository. */
export function accountSafety(dialect: DialectName) {
  const ts = dialect === "postgres" ? "timestamptz" : "text";
  return {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable("users").addColumn("email_verified_at", ts).execute();
      // Whoever set the instance up vouches for their own address. Everybody else confirms it with a reset link when needed.
      await sql`update users set email_verified_at = created_at where role = 'admin'`.execute(db);
      await db.schema.alterTable("sessions").addColumn("confirmed_at", ts).execute();
      await db.schema.alterTable("github_repositories").addColumn("access_ok", "integer", (c) => c.notNull().defaultTo(1)).execute();
      await db.schema.alterTable("github_repositories").addColumn("access_checked_at", ts).execute();
    },
  };
}
