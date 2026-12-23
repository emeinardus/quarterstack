// SPDX-License-Identifier: AGPL-3.0-only
import type { GitHubConnectionId, SkillProblem, SkillStorage, SkillStorageRepository, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";

export class SqlSkillStorageRepository implements SkillStorageRepository {
  constructor(private readonly db: Db) {}

  async find(owner: UserId): Promise<SkillStorage | null> {
    const r = await this.db.kysely.selectFrom("skill_storages").selectAll().where("owner_id", "=", owner).executeTakeFirst();
    if (!r) return null;
    return {
      ownerId: r.owner_id as UserId,
      provider: r.provider as SkillStorage["provider"],
      connectionId: r.connection_id as GitHubConnectionId,
      repoId: r.repo_id,
      fullName: r.full_name,
      branch: r.branch,
      private: !!r.private,
      url: r.url,
      commit: r.commit_sha,
      checkedAt: r.checked_at === null ? null : toDate(r.checked_at),
      error: r.error,
      problems: JSON.parse(r.problems) as SkillProblem[],
      createdAt: toDate(r.created_at),
    };
  }

  async save(s: SkillStorage): Promise<void> {
    const row = {
      provider: s.provider,
      connection_id: s.connectionId,
      repo_id: s.repoId,
      full_name: s.fullName,
      branch: s.branch,
      private: s.private ? 1 : 0,
      url: s.url,
      commit_sha: s.commit,
      checked_at: s.checkedAt && this.db.ts(s.checkedAt),
      error: s.error,
      problems: JSON.stringify(s.problems),
      created_at: this.db.ts(s.createdAt),
    };
    await this.db.kysely.insertInto("skill_storages").values({ owner_id: s.ownerId, ...row }).onConflict((oc) => oc.column("owner_id").doUpdateSet(row)).execute();
  }

  async patch(owner: UserId, c: Parameters<SkillStorageRepository["patch"]>[1]): Promise<void> {
    const row = {
      ...(c.fullName !== undefined && { full_name: c.fullName }),
      ...(c.private !== undefined && { private: c.private ? 1 : 0 }),
      ...(c.url !== undefined && { url: c.url }),
      ...(c.commit !== undefined && { commit_sha: c.commit }),
      ...(c.checkedAt !== undefined && { checked_at: c.checkedAt && this.db.ts(c.checkedAt) }),
      ...(c.error !== undefined && { error: c.error }),
      ...(c.problems !== undefined && { problems: JSON.stringify(c.problems) }),
    };
    if (Object.keys(row).length > 0) await this.db.kysely.updateTable("skill_storages").set(row).where("owner_id", "=", owner).execute();
  }
}
