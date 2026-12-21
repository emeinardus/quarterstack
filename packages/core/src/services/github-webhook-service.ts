// SPDX-License-Identifier: AGPL-3.0-only
import { languageOf, type LanguageSettings } from "./language-of";
import type { Clock } from "../ports/infrastructure";
import type { RemoteIssue, RemotePullRequest, RemoteRepo } from "../ports/github";
import type { TrackedRepo } from "../domain/github";
import type { Notifier } from "../domain/notification";
import type { GitHubConnectionRepository, GitHubDataRepository, TrackedRepoRepository } from "../ports/repositories";
import { texts, type Language } from "./mail-templates";

/** What a verified GitHub webhook told us, already reduced to Quarterdeck's own shapes. */
export type WebhookChange =
  | { kind: "pull_request"; githubRepoId: string; pull: RemotePullRequest; action?: string }
  | { kind: "issue"; githubRepoId: string; issue: RemoteIssue; action?: string }
  /** `action` is GitHub's: renamed, transferred, archived, unarchived, privatized, publicized, edited, deleted */
  | { kind: "repository"; action: string; repo: RemoteRepo };

const REPOSITORY_ACTIONS = new Set(["renamed", "transferred", "archived", "unarchived", "privatized", "publicized", "edited", "deleted"]);

/** Applies webhook changes to every person who tracks the repository. */
export class GitHubWebhookService {
  constructor(
    private readonly repos: TrackedRepoRepository,
    private readonly data: GitHubDataRepository,
    private readonly clock: Clock,
    /** Optional: without these, webhooks only keep the data current. */
    private readonly notify?: { notifier: Notifier; connections: GitHubConnectionRepository; language: Language; languageFor?: LanguageSettings["languageFor"] },
  ) {}

  /** How many tracked repositories (one per person) the change reached. 0 means nobody tracks it. */
  async apply(change: WebhookChange): Promise<number> {
    const githubId = change.kind === "repository" ? change.repo.id : change.githubRepoId;
    const tracked = await this.repos.listByGitHubId(githubId);
    const now = this.clock.now();
    for (const repo of tracked) {
      if (change.kind === "pull_request") {
        const before = await this.data.findPullRequestByNumber(repo.id, change.pull.number);
        await this.data.upsertPullRequests(repo.id, [change.pull]);
        await this.tell(repo, "pull request", change.action, change.pull, before);
      } else if (change.kind === "issue") {
        const before = await this.data.findIssueByNumber(repo.id, change.issue.number);
        await this.data.upsertIssues(repo.id, [change.issue]);
        await this.tell(repo, "issue", change.action, change.issue, before);
      } else if (!REPOSITORY_ACTIONS.has(change.action)) continue;
      else if (change.action === "deleted") {
        await this.repos.save({ ...repo, syncError: "the repository was deleted on GitHub", webhookAt: now });
        if (this.notify) {
          const t = texts(await languageOf(this.notify, repo.ownerId)).repositoryDeleted(repo.fullName);
          await this.notify.notifier.notify(repo.ownerId, { category: "repository_problem", dedupKey: `repo-deleted:${repo.id}`, ...t, link: null });
        }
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

  /**
   * Tells the person about something that is new *for them*: a pull request by somebody else, or something
   * assigned to their GitHub account. Only for the actions that mean it (opened, assigned).
   */
  private async tell(
    repo: TrackedRepo,
    kind: "pull request" | "issue",
    action: string | undefined,
    item: { number: number; title: string; url: string; author: string | null; assignees: string[] },
    before: { assignees: string[] } | null,
  ): Promise<void> {
    if (!this.notify || (action !== "opened" && action !== "assigned")) return;
    const connection = await this.notify.connections.findById(repo.ownerId, repo.connectionId);
    if (!connection) return;
    const me = connection.login.toLowerCase();
    const t = texts(await languageOf(this.notify, repo.ownerId));
    const assignedToMe = item.assignees.some((a) => a.toLowerCase() === me) && !before?.assignees.some((a) => a.toLowerCase() === me);
    const prefix = kind === "issue" ? "issue" : "pr";
    if (assignedToMe) {
      await this.notify.notifier.notify(repo.ownerId, { category: "assigned", dedupKey: `assigned:${repo.id}:${prefix}:${item.number}`, ...t.assigned(kind, repo.fullName, item.number, item.title), link: item.url });
    } else if (kind === "pull request" && action === "opened" && !before && item.author?.toLowerCase() !== me) {
      await this.notify.notifier.notify(repo.ownerId, { category: "pull_request_opened", dedupKey: `pr-opened:${repo.id}:${item.number}`, ...t.pullRequestOpened(repo.fullName, item.number, item.title, item.author), link: item.url });
    }
  }
}
