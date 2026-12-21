// SPDX-License-Identifier: AGPL-3.0-only
import type { GitHubConnection, GitHubConnectionInfo, TrackedRepo } from "../domain/github";
import { ulid, type GitHubConnectionId, type ProjectId, type TrackedRepoId, type UserId } from "../domain/ids";
import { DomainError, invalid, notFound, upstream } from "../errors";
import { GitHubTokenRejected, type GitHubClient, type RemoteRepo } from "../ports/github";
import type { Clock, Crypto } from "../ports/infrastructure";
import type { GitHubConnectionRepository, ProjectRepository, TrackedRepoFilter, TrackedRepoRepository } from "../ports/repositories";

export const MAX_SELECT_AT_ONCE = 50;
const FULL_NAME = /^(?!\.{1,2}\/)[A-Za-z0-9_.-]{1,100}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;

export interface AvailableRepo extends RemoteRepo {
  /** Id of the tracked repository when it is already selected. */
  trackedId: TrackedRepoId | null;
}

/** Connects GitHub accounts and lets a person choose which repositories Quarterdeck tracks. */
export class GitHubService {
  constructor(
    private readonly connections: GitHubConnectionRepository,
    private readonly repos: TrackedRepoRepository,
    private readonly projects: ProjectRepository,
    private readonly client: GitHubClient,
    private readonly crypto: Crypto,
    private readonly clock: Clock,
  ) {}

  async listConnections(owner: UserId): Promise<GitHubConnectionInfo[]> {
    return (await this.connections.list(owner)).map((c) => this.info(c));
  }

  /**
   * Stores a token obtained through the OAuth flow. Connecting the same GitHub account again replaces its token.
   * The token is checked against GitHub first, so a bad token is never saved.
   */
  async connect(owner: UserId, input: { token: string; scopes: string; expiresInSeconds?: number | null }): Promise<GitHubConnectionInfo> {
    const viewer = await this.call(() => this.client.viewer(input.token));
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
      this.call(() => this.client.listRepositories(this.token(connection))),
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
    const token = this.token(connection);
    const result: TrackedRepo[] = [];
    for (const name of names) {
      const remote = await this.call(() => this.client.getRepository(token, name));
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

  async unselect(owner: UserId, id: TrackedRepoId): Promise<void> {
    await this.requireRepo(owner, id);
    await this.repos.delete(owner, id);
  }

  /** Assigns the repository to a project, or detaches it with null. */
  async link(owner: UserId, id: TrackedRepoId, projectId: ProjectId | null): Promise<TrackedRepo> {
    const repo = await this.requireRepo(owner, id);
    if (projectId && !(await this.projects.findById(owner, projectId))) throw invalid("projectId", "project not found");
    const updated = { ...repo, projectId };
    await this.repos.save(updated);
    return updated;
  }

  private info(c: GitHubConnection): GitHubConnectionInfo {
    return { id: c.id, login: c.login, scopes: c.scopes, expired: !!c.expiresAt && c.expiresAt <= this.clock.now(), createdAt: c.createdAt };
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

  /** The decrypted token, only ever handed to the client port. */
  private token(c: GitHubConnection): string {
    if (c.expiresAt && c.expiresAt <= this.clock.now()) throw new DomainError("conflict", "the GitHub token has expired, connect the account again");
    return this.crypto.decrypt(c.token);
  }

  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof GitHubTokenRejected) throw new DomainError("conflict", "GitHub rejected the token, connect the account again");
      if (err instanceof DomainError) throw err;
      throw upstream("GitHub could not be reached");
    }
  }
}
