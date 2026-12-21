// SPDX-License-Identifier: AGPL-3.0-only
import type { Kysely } from "kysely";

/** Who was asked to review a pull request (JSON array as text, like assignees). Filled by the next sync. */
export function reviewRequests() {
  return {
    async up(db: Kysely<unknown>) {
      await db.schema.alterTable("github_pull_requests").addColumn("requested_reviewers", "text", (c) => c.notNull().defaultTo("[]")).execute();
    },
  };
}
