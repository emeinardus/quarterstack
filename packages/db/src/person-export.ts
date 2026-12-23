// SPDX-License-Identifier: AGPL-3.0-only
import type { UserId } from "@quarterstack/core";
import type { Db } from "./connection";
import type { TRANSFER_TABLES } from "./transfer";

type Table = (typeof TRANSFER_TABLES)[number];
/** How the rows of one person are found, and which columns are left out because they are secrets. null: nothing worth a copy. */
type Rule = { by: string; omit?: string[] } | { by: string; via: [table: Table, owner: string]; omit?: string[] } | null;

const own: Rule = { by: "owner_id" };
const mine: Rule = { by: "user_id" };

/** Every table must be named here, so a new one cannot be forgotten: the compiler insists. */
export const PERSON_TABLES: Record<Table, Rule> = {
  users: { by: "id", omit: ["password_hash"] },
  identities: mine,
  areas: own,
  projects: own,
  tasks: own,
  notes: own,
  note_links: own,
  note_tags: own,
  inbox_items: own,
  bookmarks: own,
  snippets: own,
  search_index: null, // built from the others
  github_connections: { by: "user_id", omit: ["token_ciphertext", "token_nonce", "key_version", "refresh_ciphertext", "refresh_nonce", "refresh_key_version"] },
  github_repositories: own,
  github_pull_requests: { by: "repository_id", via: ["github_repositories", "owner_id"] },
  github_issues: { by: "repository_id", via: ["github_repositories", "owner_id"] },
  notifications: mine,
  notification_preferences: mine,
  email_deliveries: null, // bookkeeping
  focus_blocks: null,
  held_mails: null,
  push_subscriptions: null, // belongs to one browser
  digest_settings: mine,
  digest_runs: null,
  standup_days: own,
  skills: own,
  skill_versions: { by: "skill_id", via: ["skills", "owner_id"] },
  skill_files: { by: "skill_id", via: ["skills", "owner_id"] },
  skill_contents: null, // the files are in the person's GitHub repository
  skill_projects: { by: "skill_id", via: ["skills", "owner_id"] },
  skill_storages: own,
  api_tokens: { by: "owner_id", omit: ["token_hash"] },
  cloud_accounts: { by: "owner_id", omit: ["credentials_ciphertext", "credentials_nonce", "key_version"] },
  cloud_snapshots: { by: "account_id", via: ["cloud_accounts", "owner_id"] },
  cloud_warnings: null,
  release_actions: null, // answers kept so that a repeated click does nothing twice
  review_rules: own,
  review_runs: own,
  config_audit: null, // belongs to the instance
};

export type PersonExport = Partial<Record<Table, Record<string, unknown>[]>>;

/** Everything of one person, without secrets, as it is in the database at one moment. */
export async function exportPerson(db: Db, owner: UserId): Promise<PersonExport> {
  const out: PersonExport = {};
  const begin = db.kysely.startTransaction();
  const trx = await (db.dialect === "postgres" ? begin.setIsolationLevel("repeatable read") : begin).execute();
  try {
    for (const [table, rule] of Object.entries(PERSON_TABLES) as [Table, Rule][]) {
      if (!rule) continue;
      let q = trx.selectFrom(table as never).selectAll();
      if ("via" in rule) q = q.where(rule.by as never, "in", trx.selectFrom(rule.via[0] as never).select("id" as never).where(rule.via[1] as never, "=", owner as never) as never);
      else q = q.where(rule.by as never, "=", owner as never);
      const rows = (await q.execute()) as Record<string, unknown>[];
      out[table] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !rule.omit?.includes(k)).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])));
    }
  } finally {
    await trx.rollback().execute(); // only read
  }
  return out;
}
