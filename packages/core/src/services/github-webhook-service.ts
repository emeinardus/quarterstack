// SPDX-License-Identifier: AGPL-3.0-only
import type { Clock } from "../ports/infrastructure";
import type { RemoteIssue, RemotePullRequest, RemoteRepo } from "../ports/github";
import type { GitHubDataRepository, TrackedRepoRepository } from "../ports/repositories";

/** What a verified GitHub webhook told us, already reduced to Quarterdeck's own shapes. */
export type WebhookChange =
  | { kind: "pull_request"; githubRepoId: string; pull: RemotePullRequest }
  | { kind: "issue"; githubRepoId: string; issue: RemoteIssue }
  /** `action` is GitHub's: renamed, transferred, archived, unarchived, privatized, publicized, edited, deleted */
  | { kind: "repository"; action: string; repo: RemoteRepo };

const REPOSITORY_ACTIONS = new Set(["renamed", "transferred", "archived", "unarchived", "privatized", "publicized", "edited", "deleted"]);

/** Applies webhook changes to every person who tracks the repository. */
export class GitHubWebhookService {
  constructor(
    private readonly repos: TrackedRepoRepository,
    private readonly data: GitHubDataRepository,
    private readonly clock: Clock,
  ) {}

  /** How many tracked repositories (one per person) the change reached. 0 means nobody tracks it. */
  async apply(change: WebhookChange): Promise<number> {
    const githubId = change.kind === "repository" ? change.repo.id : change.githubRepoId;
    const tracked = await this.repos.listByGitHubId(githubId);
    const now = this.clock.now();
    for (const repo of tracked) {
      if (change.kind === "pull_request") await this.data.upsertPullRequests(repo.id, [change.pull]);
      else if (change.kind === "issue") await this.data.upsertIssues(repo.id, [change.issue]);
      else if (!REPOSITORY_ACTIONS.has(change.action)) continue;
      else if (change.action === "deleted") {
        await this.repos.save({ ...repo, syncError: "the repository was deleted on GitHub", webhookAt: now });
        continue;
      } else {
        const r = change.repo;
        await this.repos.save({ ...repo, fullName: r.fullName, ownerLogin: r.owner, name: r.name, private: r.private, archived: r.archived, defaultBranch: r.defaultBranch, webhookAt: now });
        continue;
      }
      await this.repos.save({ ...repo, webhookAt: now });
    }
    return tracked.length;
  }
}
