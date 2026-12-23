// SPDX-License-Identifier: AGPL-3.0-only
import type {
  GitHubConnection,
  GitHubConnectionId,
  GitHubConnectionRepository,
  ProjectId,
  TrackedRepo,
  TrackedRepoFilter,
  TrackedRepoId,
  TrackedRepoPatch,
  TrackedRepoRepository,
  UserId,
} from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { GitHubConnectionsTable, GitHubRepositoriesTable } from "../schema";

export class SqlGitHubConnectionRepository implements GitHubConnectionRepository {
  constructor(private readonly db: Db) {}

  async list(owner: UserId): Promise<GitHubConnection[]> {
    const rows = await this.db.kysely.selectFrom("github_connections").selectAll().where("user_id", "=", owner).orderBy("created_at").execute();
    return rows.map(toConnection);
  }

  async findById(owner: UserId, id: GitHubConnectionId): Promise<GitHubConnection | null> {
    const row = await this.db.kysely.selectFrom("github_connections").selectAll().where("user_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return row ? toConnection(row) : null;
  }

  async findByGitHubUser(owner: UserId, githubUserId: string): Promise<GitHubConnection | null> {
    const row = await this.db.kysely.selectFrom("github_connections").selectAll().where("user_id", "=", owner).where("github_user_id", "=", githubUserId).executeTakeFirst();
    return row ? toConnection(row) : null;
  }

  async save(c: GitHubConnection): Promise<void> {
    const row = {
      id: c.id,
      user_id: c.userId,
      github_user_id: c.githubUserId,
      login: c.login,
      scopes: c.scopes,
      token_ciphertext: c.token.ciphertext,
      token_nonce: c.token.nonce,
      key_version: c.token.keyVersion,
      expires_at: c.expiresAt ? this.db.ts(c.expiresAt) : null,
      refresh_ciphertext: c.refreshToken?.ciphertext ?? null,
      refresh_nonce: c.refreshToken?.nonce ?? null,
      refresh_key_version: c.refreshToken?.keyVersion ?? null,
      created_at: this.db.ts(c.createdAt),
      updated_at: this.db.ts(c.updatedAt),
    };
    const { id: _id, user_id: _u, created_at: _c, ...changes } = row;
    await this.db.kysely.insertInto("github_connections").values(row).onConflict((oc) => oc.column("id").doUpdateSet(changes)).execute();
  }

  async delete(owner: UserId, id: GitHubConnectionId): Promise<void> {
    // Not relying on ON DELETE CASCADE alone: SQLite only enforces it with foreign_keys on.
    await this.db.kysely.deleteFrom("github_repositories").where("owner_id", "=", owner).where("connection_id", "=", id).execute();
    await this.db.kysely.deleteFrom("github_connections").where("user_id", "=", owner).where("id", "=", id).execute();
  }
}

export class SqlTrackedRepoRepository implements TrackedRepoRepository {
  constructor(private readonly db: Db) {}

  async list(owner: UserId, filter: TrackedRepoFilter = {}): Promise<TrackedRepo[]> {
    let q = this.db.kysely.selectFrom("github_repositories").selectAll().where("owner_id", "=", owner);
    if (filter.projectId) q = q.where("project_id", "=", filter.projectId);
    if (filter.connectionId) q = q.where("connection_id", "=", filter.connectionId);
    return (await q.orderBy("full_name").execute()).map(toRepo);
  }

  async findById(owner: UserId, id: TrackedRepoId): Promise<TrackedRepo | null> {
    const row = await this.db.kysely.selectFrom("github_repositories").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return row ? toRepo(row) : null;
  }

  async findByGitHubId(owner: UserId, githubId: string): Promise<TrackedRepo | null> {
    const row = await this.db.kysely.selectFrom("github_repositories").selectAll().where("owner_id", "=", owner).where("github_id", "=", githubId).executeTakeFirst();
    return row ? toRepo(row) : null;
  }

  async listByGitHubId(githubId: string): Promise<TrackedRepo[]> {
    return (await this.db.kysely.selectFrom("github_repositories").selectAll().where("github_id", "=", githubId).execute()).map(toRepo);
  }

  async save(r: TrackedRepo): Promise<void> {
    const row = {
      id: r.id,
      owner_id: r.ownerId,
      connection_id: r.connectionId,
      github_id: r.githubId,
      full_name: r.fullName,
      owner_login: r.ownerLogin,
      name: r.name,
      is_private: r.private ? 1 : 0,
      archived: r.archived ? 1 : 0,
      default_branch: r.defaultBranch,
      project_id: r.projectId,
      synced_at: r.syncedAt ? this.db.ts(r.syncedAt) : null,
      sync_error: r.syncError,
      webhook_at: r.webhookAt ? this.db.ts(r.webhookAt) : null,
      access_ok: r.accessOk === false ? 0 : 1,
      access_checked_at: r.accessCheckedAt ? this.db.ts(r.accessCheckedAt) : null,
      created_at: this.db.ts(r.createdAt),
    };
    const { id: _id, owner_id: _o, created_at: _c, ...changes } = row;
    await this.db.kysely.insertInto("github_repositories").values(row).onConflict((oc) => oc.column("id").doUpdateSet(changes)).execute();
  }

  async patch(id: TrackedRepoId, c: TrackedRepoPatch): Promise<boolean> {
    const at = (d: Date | null) => (d ? this.db.ts(d) : null);
    const r = await this.db.kysely
      .updateTable("github_repositories")
      .set({
        ...(c.fullName !== undefined && { full_name: c.fullName }),
        ...(c.ownerLogin !== undefined && { owner_login: c.ownerLogin }),
        ...(c.name !== undefined && { name: c.name }),
        ...(c.private !== undefined && { is_private: c.private ? 1 : 0 }),
        ...(c.archived !== undefined && { archived: c.archived ? 1 : 0 }),
        ...(c.defaultBranch !== undefined && { default_branch: c.defaultBranch }),
        ...(c.projectId !== undefined && { project_id: c.projectId }),
        ...(c.syncedAt !== undefined && { synced_at: at(c.syncedAt) }),
        ...(c.syncError !== undefined && { sync_error: c.syncError }),
        ...(c.webhookAt !== undefined && { webhook_at: at(c.webhookAt) }),
        ...(c.accessOk !== undefined && { access_ok: c.accessOk ? 1 : 0 }),
        ...(c.accessCheckedAt !== undefined && { access_checked_at: at(c.accessCheckedAt) }),
      })
      .where("id", "=", id)
      .executeTakeFirst();
    return Number(r.numUpdatedRows ?? 0) > 0;
  }

  async delete(owner: UserId, id: TrackedRepoId): Promise<void> {
    await this.db.kysely.deleteFrom("github_repositories").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}

function toConnection(r: Selectable<GitHubConnectionsTable>): GitHubConnection {
  return {
    id: r.id as GitHubConnectionId,
    userId: r.user_id as UserId,
    githubUserId: r.github_user_id,
    login: r.login,
    scopes: r.scopes,
    token: { ciphertext: r.token_ciphertext, nonce: r.token_nonce, keyVersion: Number(r.key_version) },
    refreshToken: r.refresh_ciphertext && r.refresh_nonce ? { ciphertext: r.refresh_ciphertext, nonce: r.refresh_nonce, keyVersion: Number(r.refresh_key_version) } : null,
    expiresAt: r.expires_at ? toDate(r.expires_at) : null,
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}

function toRepo(r: Selectable<GitHubRepositoriesTable>): TrackedRepo {
  return {
    id: r.id as TrackedRepoId,
    ownerId: r.owner_id as UserId,
    connectionId: r.connection_id as GitHubConnectionId,
    githubId: r.github_id,
    fullName: r.full_name,
    ownerLogin: r.owner_login,
    name: r.name,
    private: Number(r.is_private) === 1,
    archived: Number(r.archived) === 1,
    defaultBranch: r.default_branch,
    projectId: r.project_id as ProjectId | null,
    syncedAt: r.synced_at ? toDate(r.synced_at) : null,
    syncError: r.sync_error,
    webhookAt: r.webhook_at ? toDate(r.webhook_at) : null,
    accessOk: Number(r.access_ok) === 1,
    accessCheckedAt: r.access_checked_at ? toDate(r.access_checked_at) : null,
    createdAt: toDate(r.created_at),
  };
}
