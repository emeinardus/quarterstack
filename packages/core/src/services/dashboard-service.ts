// SPDX-License-Identifier: AGPL-3.0-only
import type { ProjectId, UserId } from "../domain/ids";
import type { Task } from "../domain/project";
import type { GitHubConnectionRepository, GitHubDataRepository, DashboardRepository, ProjectRepository, TrackedRepoRepository, UserRepository } from "../ports/repositories";
import type { Clock } from "../ports/infrastructure";
import type { CloudUsageService } from "./cloud-usage-service";
import { isTimeZone, localMoment } from "./digest-schedule";

export type ActivitySource = "github" | "task" | "note";

export interface ActivityItem {
  source: ActivitySource;
  kind: "pull request" | "issue" | "task" | "note";
  action: "created" | "updated" | "done" | "closed" | "merged";
  title: string;
  /** "owner/name#12" for GitHub items. */
  ref: string | null;
  url: string | null;
  projectId: string | null;
  projectName: string | null;
  at: Date;
}

export interface ReviewRequest {
  repo: string;
  number: number;
  title: string;
  author: string | null;
  url: string;
  projectName: string | null;
  updatedAt: Date;
}

export interface Dashboard {
  today: string;
  counts: { open: number; dueToday: number; overdue: number; reviews: number; openPulls: number };
  reviews: ReviewRequest[];
  tasks: (Pick<Task, "id" | "title" | "priority" | "dueDate" | "projectId" | "status"> & { projectName: string | null })[];
  activity: ActivityItem[];
  /** How many cloud accounts are set up, whether or not they report a quota. */
  cloudAccounts: number;
  /** The cloud quotas closest to their limit. */
  quotas: { account: string; metric: string; percent: number }[];
  /** null until a repository is tracked. */
  sync: { lastAt: Date | null; failed: number; repositories: number } | null;
}

export interface DashboardFilter {
  projectId?: ProjectId;
  source?: ActivitySource;
}

const SHOWN = 10;
const TIMELINE = 20;

export class DashboardService {
  constructor(
    private readonly data: DashboardRepository,
    private readonly github: GitHubDataRepository,
    private readonly connections: GitHubConnectionRepository,
    private readonly repositories: TrackedRepoRepository,
    private readonly projects: ProjectRepository,
    private readonly users: UserRepository,
    private readonly cloud: CloudUsageService,
    private readonly clock: Clock,
  ) {}

  async get(owner: UserId, filter: DashboardFilter = {}): Promise<Dashboard> {
    const user = await this.users.findById(owner);
    const zone = user && isTimeZone(user.timezone) ? user.timezone : "UTC";
    const today = localMoment(this.clock.now(), zone).date;
    const { projectId, source } = filter;
    const wants = (s: ActivitySource) => !source || source === s;

    const [counts, due, projects, connections, repos, openPulls, accounts] = await Promise.all([
      this.data.taskCounts(owner, today, projectId),
      this.data.dueTasks(owner, today, SHOWN, projectId),
      this.projects.list(owner, {}, { limit: 500 }),
      this.connections.list(owner),
      this.repositories.list(owner),
      this.github.listPullRequests(owner, { state: ["open"], projectId }, 500),
      this.cloud.list(owner),
    ]);
    const names = new Map(projects.items.map((p) => [p.id as string, p.name]));
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    const logins = new Set(connections.map((c) => c.login.toLowerCase()));
    const waiting = openPulls.filter((p) => !p.draft && (p.requestedReviewers ?? []).some((r) => logins.has(r.toLowerCase())));

    const activity: ActivityItem[] = [];
    if (wants("github")) {
      const [pulls, issues] = await Promise.all([
        this.github.listPullRequests(owner, { projectId }, TIMELINE),
        this.github.listIssues(owner, { projectId }, TIMELINE),
      ]);
      for (const p of pulls) {
        const action = p.state === "merged" ? "merged" : p.state === "closed" ? "closed" : isNew(p) ? "created" : "updated";
        activity.push({ source: "github", kind: "pull request", action, title: p.title, ref: `${p.repoFullName}#${p.number}`, url: p.url, projectId: p.projectId, projectName: name(p.projectId), at: p.updatedAt });
      }
      for (const i of issues) {
        const action = i.state === "closed" ? "closed" : isNew(i) ? "created" : "updated";
        activity.push({ source: "github", kind: "issue", action, title: i.title, ref: `${i.repoFullName}#${i.number}`, url: i.url, projectId: i.projectId, projectName: name(i.projectId), at: i.updatedAt });
      }
    }
    if (wants("task")) {
      for (const t of await this.data.recentTasks(owner, TIMELINE, projectId)) {
        const action = t.status === "done" ? "done" : isNew(t) ? "created" : "updated";
        activity.push({ source: "task", kind: "task", action, title: t.title, ref: null, url: null, projectId: t.projectId, projectName: name(t.projectId), at: t.updatedAt });
      }
    }
    if (wants("note")) {
      for (const n of await this.data.recentNotes(owner, TIMELINE, projectId)) {
        activity.push({ source: "note", kind: "note", action: isNew(n) ? "created" : "updated", title: n.title, ref: null, url: null, projectId: n.projectId, projectName: name(n.projectId), at: n.updatedAt });
      }
    }
    activity.sort((a, b) => b.at.getTime() - a.at.getTime());

    const quotas = accounts
      .filter((a) => a.enabled)
      .flatMap((a) => a.metrics.filter((m) => m.percent !== null).map((m) => ({ account: a.name, metric: m.label, percent: m.percent! })))
      .sort((a, b) => b.percent - a.percent)
      .slice(0, 3);

    const synced = repos.map((r) => r.syncedAt?.getTime() ?? 0);
    return {
      today,
      counts: { ...counts, reviews: waiting.length, openPulls: openPulls.length },
      reviews: waiting.slice(0, SHOWN).map((p) => ({ repo: p.repoFullName, number: p.number, title: p.title, author: p.author, url: p.url, projectName: name(p.projectId), updatedAt: p.updatedAt })),
      tasks: due.map((t) => ({ id: t.id, title: t.title, priority: t.priority, dueDate: t.dueDate, projectId: t.projectId, status: t.status, projectName: name(t.projectId) })),
      activity: activity.slice(0, TIMELINE),
      cloudAccounts: accounts.length,
      quotas,
      sync: repos.length ? { lastAt: Math.max(...synced) > 0 ? new Date(Math.max(...synced)) : null, failed: repos.filter((r) => r.syncError).length, repositories: repos.length } : null,
    };
  }
}

/** Not touched since it was made. */
function isNew(x: { createdAt: Date; updatedAt: Date }) {
  return x.updatedAt.getTime() - x.createdAt.getTime() < 1000;
}
