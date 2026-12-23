// SPDX-License-Identifier: AGPL-3.0-only
import type { AreaId } from "../domain/area";
import type { GitHubConnection, GitHubConnectionInfo, TrackedRepo } from "../domain/github";
import { ulid, type GitHubConnectionId, type ProjectId, type TrackedRepoId, type UserId } from "../domain/ids";
import { invalid, notFound } from "../errors";
import type { GitHubClient, RemoteRepo } from "../ports/github";
import type { Clock, Crypto } from "../ports/infrastructure";
import { GitHubAccess } from "./github-access";
import type { ProjectService } from "./project-service";
import type { GitHubConnectionRepository, ProjectRepository, TrackedRepoFilter, TrackedRepoRepository } from "../ports/repositories";

export const MAX_SELECT_AT_ONCE = 50;
const FULL_NAME = /^(?!\.{1,2}\/)[A-Za-z0-9_.-]{1,100}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;

export interface AvailableRepo extends RemoteRepo {
  /** Id of the tracked repository when it is already selected. */
  trackedId: TrackedRepoId | null;
}

/** Connects GitHub accounts and lets a person choose which repositories Quarterstack tracks. */
export class GitHubService {
  constructor(
    private readonly connections: GitHubConnectionRepository,
    private readonly repos: TrackedRepoRepository,
    private readonly projects: ProjectRepository,
    private readonly client: GitHubClient,
    private readonly crypto: Crypto,
    private readonly clock: Clock,
  ) {
    this.access = new GitHubAccess(crypto, clock);
  }

  private readonly access: GitHubAccess;

  async listConnections(owner: UserId): Promise<GitHubConnectionInfo[]> {
    return (await this.connections.list(owner)).map((c) => this.info(c));
  }

  /**
   * Stores a token obtained through the OAuth flow. Connecting the same GitHub account again replaces its token.
   * The token is checked against GitHub first, so a bad token is never saved.
   */
  async connect(owner: UserId, input: { token: string; scopes: string; expiresInSeconds?: number | null; refreshToken?: string | null }): Promise<GitHubConnectionInfo> {
    const viewer = await this.access.call(() => this.client.viewer(input.token));
    const now = this.clock.now();
    const existing = await this.connections.findByGitHubUser(owner, viewer.id);
    const connection: GitHubConnection = {
      id: existing?.id ?? (ulid(now.getTime()) as GitHubConnectionId),
      userId: owner,
      githubUserId: viewer.id,
      login: viewer.login,
      scopes: input.scopes,
      token: this.crypto.encrypt(input.token),
      expiresAt: input.expiresInSeconds ? new Date(now.getTime() + input.expiresInSeconds * 1000) : null,
      refreshToken: input.refreshToken ? this.crypto.encrypt(input.refreshToken) : null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await this.connections.save(connection);
    return this.info(connection);
  }

  /** Removes the connection, its stored token and the repositories chosen through it. */
  async disconnect(owner: UserId, id: GitHubConnectionId): Promise<void> {
    await this.requireConnection(owner, id);
    await this.connections.delete(owner, id);
  }

  /** Every repository the connected account can see, marked when already selected. */
  async available(owner: UserId, id: GitHubConnectionId): Promise<{ items: AvailableRepo[]; truncated: boolean }> {
    const connection = await this.requireConnection(owner, id);
    const [remote, tracked] = await Promise.all([
      this.access.call(() => this.client.listRepositories(this.access.token(connection))),
      this.repos.list(owner, { connectionId: id }),
    ]);
    const byGitHubId = new Map(tracked.map((t) => [t.githubId, t.id]));
    return { items: remote.items.map((r) => ({ ...r, trackedId: byGitHubId.get(r.id) ?? null })), truncated: remote.truncated };
  }

  /** Selects repositories by name. Every name is checked against GitHub; already selected ones are kept as they are. */
  async select(owner: UserId, id: GitHubConnectionId, fullNames: string[]): Promise<TrackedRepo[]> {
    const names = [...new Set(fullNames.map((n) => n.trim()))];
    if (names.length === 0) throw invalid("fullNames", "choose at least one repository");
    if (names.length > MAX_SELECT_AT_ONCE) throw invalid("fullNames", `at most ${MAX_SELECT_AT_ONCE} repositories at once`);
    for (const n of names) if (!FULL_NAME.test(n)) throw invalid("fullNames", `"${n.slice(0, 60)}" is not a repository name (owner/name)`);
    const connection = await this.requireConnection(owner, id);
    const token = this.access.token(connection);
    const result: TrackedRepo[] = [];
    for (const name of names) {
      const remote = await this.access.call(() => this.client.getRepository(token, name));
      if (!remote) throw invalid("fullNames", `${name} does not exist or this account cannot see it`);
      const existing = await this.repos.findByGitHubId(owner, remote.id);
      if (existing) {
        result.push(existing);
        continue;
      }
      const now = this.clock.now();
      const repo: TrackedRepo = {
        id: ulid(now.getTime()) as TrackedRepoId,
        ownerId: owner,
        connectionId: id,
        githubId: remote.id,
        fullName: remote.fullName,
        ownerLogin: remote.owner,
        name: remote.name,
        private: remote.private,
        archived: remote.archived,
        defaultBranch: remote.defaultBranch,
        projectId: null,
        syncedAt: null,
        syncError: null,
        webhookAt: null,
        accessOk: true,
        accessCheckedAt: now,
        createdAt: now,
      };
      await this.repos.save(repo);
      result.push(repo);
    }
    return result;
  }

  listRepositories(owner: UserId, filter: TrackedRepoFilter = {}): Promise<TrackedRepo[]> {
    return this.repos.list(owner, filter);
  }

  /** Turns chosen repositories into projects. A project of that name in the same area that has no repository yet is used instead of a second one. */
  async makeProjects(owner: UserId, ids: TrackedRepoId[], areaId: AreaId | null, projects: Pick<ProjectService, "create">): Promise<TrackedRepo[]> {
    const wanted = [...new Set(ids)];
    if (wanted.length === 0) throw invalid("repositoryIds", "choose at least one repository");
    if (wanted.length > MAX_SELECT_AT_ONCE) throw invalid("repositoryIds", `at most ${MAX_SELECT_AT_ONCE} repositories at once`);
    const tracked = await this.repos.list(owner);
    const chosen = wanted.map((id) => tracked.find((r) => r.id === id) ?? null);
    if (chosen.includes(null)) throw notFound("repository");
    const known = (await this.projects.list(owner, { status: ["active", "planned", "paused"] }, { limit: 200, cursor: null })).items.filter((p) => p.areaId === areaId);
    const taken = new Set(tracked.map((r) => r.projectId));
    const result: TrackedRepo[] = [];
    for (const repo of chosen as TrackedRepo[]) {
      if (repo.projectId) {
        result.push(repo);
        continue;
      }
      const same = known.find((p) => p.name.toLowerCase() === repo.name.toLowerCase());
      const project = same && !taken.has(same.id) ? same : await projects.create(owner, { name: (same ? repo.fullName : repo.name).slice(0, 120), areaId });
      taken.add(project.id);
      known.push(project);
      result.push(await this.link(owner, repo.id, project.id));
    }
    return result;
  }

  async unselect(owner: UserId, id: TrackedRepoId): Promise<void> {
    await this.requireRepo(owner, id);
    await this.repos.delete(owner, id);
  }

  /** Assigns the repository to a project, or detaches it with null. */
  async link(owner: UserId, id: TrackedRepoId, projectId: ProjectId | null): Promise<TrackedRepo> {
    const repo = await this.requireRepo(owner, id);
    if (projectId && !(await this.projects.findById(owner, projectId))) throw invalid("projectId", "project not found");
    if (!(await this.repos.patch(id, { projectId }))) throw notFound("repository");
    return { ...repo, projectId };
  }

  private info(c: GitHubConnection): GitHubConnectionInfo {
    return { id: c.id, login: c.login, scopes: c.scopes, expired: this.access.expired(c), createdAt: c.createdAt };
  }

  private async requireConnection(owner: UserId, id: GitHubConnectionId): Promise<GitHubConnection> {
    const c = await this.connections.findById(owner, id);
    if (!c) throw notFound("GitHub connection");
    return c;
  }

  private async requireRepo(owner: UserId, id: TrackedRepoId): Promise<TrackedRepo> {
    const r = await this.repos.findById(owner, id);
    if (!r) throw notFound("repository");
    return r;
  }
}
