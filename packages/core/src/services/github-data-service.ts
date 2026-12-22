// SPDX-License-Identifier: AGPL-3.0-only
import type { Issue, IssueState, PullRequest, PullRequestState, TrackedRepo } from "../domain/github";
import type { TrackedRepoId, UserId } from "../domain/ids";
import type { Task } from "../domain/project";
import { DomainError, invalid, notFound } from "../errors";
import { GitHubRepoGone, GitHubTokenRejected, type GitHubClient } from "../ports/github";
import type { Clock, Crypto } from "../ports/infrastructure";
import type { CodeFilter, GitHubConnectionRepository, GitHubDataRepository, TrackedRepoRepository } from "../ports/repositories";
import { GitHubAccess } from "./github-access";
import type { TaskService } from "./task-service";

export const SYNC_MAX_PAGES = 5;
/** Items changed shortly before the last sync are fetched again, so nothing slips through a clock difference. */
const OVERLAP_MS = 5 * 60_000;
/** How long an answer of GitHub about access to a private repository counts for webhooks. */
const ACCESS_MS = 6 * 3600_000;
const LOST = "the repository no longer exists or this account lost access to it";

class LostAccess extends DomainError {}

export interface SyncResult {
  repositoryId: TrackedRepoId;
  fullName: string;
  pullRequests: number;
  issues: number;
  /** More changed than one sync reads; the next sync continues from now, so older changes are missed. */
  truncated: boolean;
  syncedAt: Date;
}

/** Copies pull requests and issues of tracked repositories from GitHub and serves them from the database. */
export class GitHubDataService {
  private readonly access: GitHubAccess;

  constructor(
    private readonly connections: GitHubConnectionRepository,
    private readonly repos: TrackedRepoRepository,
    private readonly data: GitHubDataRepository,
    private readonly client: GitHubClient,
    crypto: Crypto,
    private readonly clock: Clock,
    private readonly tasks: TaskService,
  ) {
    this.access = new GitHubAccess(crypto, clock);
  }

  /**
   * Fetches what changed since the last sync (everything, up to a limit, the first time).
   * A failure is remembered on the repository (`syncError`) and thrown.
   */
  async sync(owner: UserId, repositoryId: TrackedRepoId): Promise<SyncResult> {
    const repo = await this.repos.findById(owner, repositoryId);
    if (!repo) throw notFound("repository");
    const startedAt = this.clock.now();
    try {
      const connection = await this.connections.findById(owner, repo.connectionId);
      if (!connection) throw notFound("GitHub connection");
      const token = this.access.token(connection);
      const options = { since: repo.syncedAt ? new Date(repo.syncedAt.getTime() - OVERLAP_MS) : undefined, maxPages: SYNC_MAX_PAGES };
      const pulls = await this.fetch(() => this.client.listPullRequests(token, repo.fullName, options));
      const issues = await this.fetch(() => this.client.listIssues(token, repo.fullName, options));
      if (!(await this.repos.findById(owner, repositoryId))) throw notFound("repository"); // removed while GitHub was asked
      await this.data.upsertPullRequests(repo.id, pulls.items);
      await this.data.upsertIssues(repo.id, issues.items);
      await this.repos.patch(repo.id, { syncedAt: startedAt, syncError: null, accessOk: true, accessCheckedAt: startedAt });
      return { repositoryId: repo.id, fullName: repo.fullName, pullRequests: pulls.items.length, issues: issues.items.length, truncated: pulls.truncated || issues.truncated, syncedAt: startedAt };
    } catch (err) {
      const message = errorMessage(err);
      await this.repos.patch(repo.id, { syncError: message, ...(err instanceof LostAccess && { accessOk: false, accessCheckedAt: startedAt }) });
      throw err instanceof DomainError ? err : new DomainError("upstream", message);
    }
  }

  /**
   * Webhooks belong to a repository, not to a person: before one tells somebody about a private repository, GitHub is
   * asked now and then whether that person can still see it. Returns the repository as it is stored now, or null when they
   * cannot, or when nobody could tell.
   */
  async stillVisible(repo: TrackedRepo): Promise<TrackedRepo | null> {
    if (!repo.private) return repo;
    const now = this.clock.now();
    if (repo.accessCheckedAt && now.getTime() - repo.accessCheckedAt.getTime() < ACCESS_MS) return repo.accessOk === false ? null : repo;
    try {
      const connection = await this.connections.findById(repo.ownerId, repo.connectionId);
      if (!connection) return null;
      const remote = await this.access.call(() => this.client.getRepository(this.access.token(connection), repo.fullName));
      const ok = remote?.id === repo.githubId;
      const next: TrackedRepo = { ...repo, accessOk: ok, accessCheckedAt: now, ...(!ok && { syncError: LOST }) };
      await this.repos.patch(repo.id, { private: repo.private, accessOk: ok, accessCheckedAt: now, ...(!ok && { syncError: LOST }) });
      return ok ? next : null;
    } catch {
      return null; // the next refresh brings what was missed
    }
  }

  async pullRequests(owner: UserId, filter: CodeFilter<PullRequestState> = {}, limit = 100): Promise<PullRequest[]> {
    return this.data.listPullRequests(owner, filter, clamp(limit));
  }

  async issues(owner: UserId, filter: CodeFilter<IssueState> = {}, limit = 100): Promise<Issue[]> {
    return this.data.listIssues(owner, filter, clamp(limit));
  }

  /**
   * Makes a task from an issue, in the project of the issue's repository. Asking twice returns the same task.
   * `created` tells the two cases apart.
   */
  async issueToTask(owner: UserId, issueId: string): Promise<{ task: Task; created: boolean }> {
    const issue = await this.data.findIssue(owner, issueId);
    if (!issue) throw notFound("issue");
    const ref = `${issue.repoFullName}#${issue.number}`;
    const existing = await this.tasks.findByGitHubIssue(owner, ref);
    if (existing) return { task: existing, created: false };
    if (!issue.projectId) throw invalid("projectId", "assign the repository to a project first");
    const task = await this.tasks.create(owner, {
      projectId: issue.projectId,
      title: issue.title.slice(0, 200),
      description: `${issue.url}${issue.labels.length ? `\n\nLabels: ${issue.labels.join(", ")}` : ""}`,
      status: issue.state === "closed" ? "done" : "open",
      githubIssueId: ref,
    });
    return { task, created: true };
  }

  private fetch<T>(fn: () => Promise<T>): Promise<T> {
    return this.access.call(async () => {
      try {
        return await fn();
      } catch (err) {
        if (err instanceof GitHubRepoGone) throw new LostAccess("conflict", LOST);
        throw err;
      }
    });
  }
}

const clamp = (n: number) => Math.min(Math.max(Math.trunc(n) || 100, 1), 500);

/** A message safe to store and show: only what we wrote ourselves, never raw errors. */
function errorMessage(err: unknown): string {
  if (err instanceof DomainError) return err.message;
  if (err instanceof GitHubTokenRejected) return "GitHub rejected the token, connect the account again";
  return "GitHub could not be reached";
}
