// SPDX-License-Identifier: AGPL-3.0-only
import { ulid } from "@quarterstack/core";
import type {
  CodeFilter,
  GitHubDataRepository,
  Issue,
  IssueId,
  IssueState,
  ProjectId,
  PullRequest,
  PullRequestId,
  PullRequestState,
  TrackedRepoId,
  UserId,
} from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { GitHubIssuesTable, GitHubPullRequestsTable } from "../schema";

const CHUNK = 50;

type PullInput = Parameters<GitHubDataRepository["upsertPullRequests"]>[1][number];
type IssueInput = Parameters<GitHubDataRepository["upsertIssues"]>[1][number];

export class SqlGitHubDataRepository implements GitHubDataRepository {
  constructor(private readonly db: Db) {}

  async upsertPullRequests(repositoryId: TrackedRepoId, items: PullInput[]): Promise<void> {
    for (let i = 0; i < items.length; i += CHUNK) {
      const rows = items.slice(i, i + CHUNK).map((p) => ({
        id: ulid(),
        repository_id: repositoryId,
        number: p.number,
        title: p.title,
        author: p.author,
        state: p.state,
        draft: p.draft ? 1 : 0,
        head_ref: p.headRef,
        base_ref: p.baseRef,
        head_sha: p.headSha,
        url: p.url,
        assignees: JSON.stringify(p.assignees),
        requested_reviewers: JSON.stringify(p.requestedReviewers ?? []),
        labels: JSON.stringify(p.labels),
        created_at: this.db.ts(p.createdAt),
        updated_at: this.db.ts(p.updatedAt),
        closed_at: p.closedAt ? this.db.ts(p.closedAt) : null,
        merged_at: p.mergedAt ? this.db.ts(p.mergedAt) : null,
      }));
      await this.db.kysely
        .insertInto("github_pull_requests")
        .values(rows)
        .onConflict((oc) =>
          oc.columns(["repository_id", "number"]).doUpdateSet((eb) => ({
            title: eb.ref("excluded.title"), author: eb.ref("excluded.author"), state: eb.ref("excluded.state"), draft: eb.ref("excluded.draft"),
            head_ref: eb.ref("excluded.head_ref"), base_ref: eb.ref("excluded.base_ref"), head_sha: eb.ref("excluded.head_sha"), url: eb.ref("excluded.url"),
            assignees: eb.ref("excluded.assignees"), requested_reviewers: eb.ref("excluded.requested_reviewers"), labels: eb.ref("excluded.labels"), updated_at: eb.ref("excluded.updated_at"),
            closed_at: eb.ref("excluded.closed_at"), merged_at: eb.ref("excluded.merged_at"),
          })).where((eb) => eb("github_pull_requests.updated_at", "<=", eb.ref("excluded.updated_at"))),
        )
        .execute();
    }
  }

  async upsertIssues(repositoryId: TrackedRepoId, items: IssueInput[]): Promise<void> {
    for (let i = 0; i < items.length; i += CHUNK) {
      const rows = items.slice(i, i + CHUNK).map((p) => ({
        id: ulid(),
        repository_id: repositoryId,
        number: p.number,
        title: p.title,
        author: p.author,
        state: p.state,
        url: p.url,
        assignees: JSON.stringify(p.assignees),
        labels: JSON.stringify(p.labels),
        created_at: this.db.ts(p.createdAt),
        updated_at: this.db.ts(p.updatedAt),
        closed_at: p.closedAt ? this.db.ts(p.closedAt) : null,
      }));
      await this.db.kysely
        .insertInto("github_issues")
        .values(rows)
        .onConflict((oc) =>
          oc.columns(["repository_id", "number"]).doUpdateSet((eb) => ({
            title: eb.ref("excluded.title"), author: eb.ref("excluded.author"), state: eb.ref("excluded.state"), url: eb.ref("excluded.url"),
            assignees: eb.ref("excluded.assignees"), labels: eb.ref("excluded.labels"), updated_at: eb.ref("excluded.updated_at"), closed_at: eb.ref("excluded.closed_at"),
          })).where((eb) => eb("github_issues.updated_at", "<=", eb.ref("excluded.updated_at"))),
        )
        .execute();
    }
  }

  async listPullRequests(owner: UserId, filter: CodeFilter<PullRequestState>, limit: number): Promise<PullRequest[]> {
    let q = this.db.kysely
      .selectFrom("github_pull_requests as p")
      .innerJoin("github_repositories as r", "r.id", "p.repository_id")
      .selectAll("p")
      .select(["r.full_name as repo_full_name", "r.project_id as repo_project_id"])
      .where("r.owner_id", "=", owner);
    if (filter.repositoryId) q = q.where("p.repository_id", "=", filter.repositoryId);
    if (filter.projectId) q = q.where("r.project_id", "=", filter.projectId);
    if (filter.state?.length) q = q.where("p.state", "in", filter.state);
    return (await q.orderBy("p.updated_at", "desc").orderBy("p.id", "desc").limit(limit).execute()).map(toPull);
  }

  async listIssues(owner: UserId, filter: CodeFilter<IssueState>, limit: number): Promise<Issue[]> {
    let q = this.db.kysely
      .selectFrom("github_issues as i")
      .innerJoin("github_repositories as r", "r.id", "i.repository_id")
      .selectAll("i")
      .select(["r.full_name as repo_full_name", "r.project_id as repo_project_id"])
      .where("r.owner_id", "=", owner);
    if (filter.repositoryId) q = q.where("i.repository_id", "=", filter.repositoryId);
    if (filter.projectId) q = q.where("r.project_id", "=", filter.projectId);
    if (filter.state?.length) q = q.where("i.state", "in", filter.state);
    return (await q.orderBy("i.updated_at", "desc").orderBy("i.id", "desc").limit(limit).execute()).map(toIssue);
  }

  async findPullRequestByNumber(repositoryId: TrackedRepoId, number: number) {
    const row = await this.db.kysely.selectFrom("github_pull_requests").select("assignees").where("repository_id", "=", repositoryId).where("number", "=", number).executeTakeFirst();
    return row ? { assignees: JSON.parse(row.assignees) as string[] } : null;
  }

  async findIssueByNumber(repositoryId: TrackedRepoId, number: number) {
    const row = await this.db.kysely.selectFrom("github_issues").select("assignees").where("repository_id", "=", repositoryId).where("number", "=", number).executeTakeFirst();
    return row ? { assignees: JSON.parse(row.assignees) as string[] } : null;
  }

  async findIssue(owner: UserId, id: string): Promise<Issue | null> {
    const row = await this.db.kysely
      .selectFrom("github_issues as i")
      .innerJoin("github_repositories as r", "r.id", "i.repository_id")
      .selectAll("i")
      .select(["r.full_name as repo_full_name", "r.project_id as repo_project_id"])
      .where("r.owner_id", "=", owner)
      .where("i.id", "=", id)
      .executeTakeFirst();
    return row ? toIssue(row) : null;
  }
}

type Joined = { repo_full_name: string; repo_project_id: string | null };

const list = (json: string): string[] => {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
};

function toPull(r: Selectable<GitHubPullRequestsTable> & Joined): PullRequest {
  return {
    id: r.id as PullRequestId,
    repositoryId: r.repository_id as TrackedRepoId,
    repoFullName: r.repo_full_name,
    projectId: r.repo_project_id as ProjectId | null,
    number: Number(r.number),
    title: r.title,
    author: r.author,
    state: r.state as PullRequestState,
    draft: Number(r.draft) === 1,
    headRef: r.head_ref,
    baseRef: r.base_ref,
    headSha: r.head_sha,
    url: r.url,
    assignees: list(r.assignees),
    requestedReviewers: list(r.requested_reviewers),
    labels: list(r.labels),
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
    closedAt: r.closed_at ? toDate(r.closed_at) : null,
    mergedAt: r.merged_at ? toDate(r.merged_at) : null,
  };
}

function toIssue(r: Selectable<GitHubIssuesTable> & Joined): Issue {
  return {
    id: r.id as IssueId,
    repositoryId: r.repository_id as TrackedRepoId,
    repoFullName: r.repo_full_name,
    projectId: r.repo_project_id as ProjectId | null,
    number: Number(r.number),
    title: r.title,
    author: r.author,
    state: r.state as IssueState,
    url: r.url,
    assignees: list(r.assignees),
    labels: list(r.labels),
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
    closedAt: r.closed_at ? toDate(r.closed_at) : null,
  };
}
