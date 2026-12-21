// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";

/** Refresh token of a GitHub App connection, encrypted like the access token. */
export function githubRefresh() {
  return {
    async up(db: Kysely<unknown>) {
      // One column per statement: SQLite adds only one at a time.
      await db.schema.alterTable("github_connections").addColumn("refresh_ciphertext", "text").execute();
      await db.schema.alterTable("github_connections").addColumn("refresh_nonce", "text").execute();
      await db.schema.alterTable("github_connections").addColumn("refresh_key_version", "integer").execute();
    },
  };
}
