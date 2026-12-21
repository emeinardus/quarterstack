// SPDX-License-Identifier: AGPL-3.0-only
import { ulid, type ProjectId, type TaskId, type UserId } from "../domain/ids";
import { TASK_PRIORITIES, TASK_STATUSES, type Task, type TaskPriority, type TaskStatus } from "../domain/project";
import { invalid, notFound } from "../errors";
import type { Clock } from "../ports/infrastructure";
import type { Page, ProjectRepository, TaskFilter, TaskRepository } from "../ports/repositories";
import { MAX_INDEXED_BODY, type SearchIndex } from "../ports/search";
import { isoDate, text } from "./validation";

export interface TaskInput {
  projectId: ProjectId;
  title: string;
  description?: string | null;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueDate?: string | null;
  /** Set when the task was made from a GitHub issue ("owner/name#12"). */
  githubIssueId?: string | null;
}

export class TaskService {
  constructor(
    private readonly tasks: TaskRepository,
    private readonly projects: ProjectRepository,
    private readonly clock: Clock,
    private readonly index?: SearchIndex,
  ) {}

  async create(owner: UserId, input: TaskInput): Promise<Task> {
    validate(input, true);
    await this.requireProject(owner, input.projectId);
    const now = this.clock.now();
    const task: Task = {
      id: ulid(now.getTime()) as TaskId,
      ownerId: owner,
      projectId: input.projectId,
      title: input.title.trim(),
      description: input.description ?? null,
      status: input.status ?? "open",
      priority: input.priority ?? "medium",
      dueDate: input.dueDate ?? null,
      githubIssueId: input.githubIssueId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    await this.tasks.save(task);
    await this.reindex(task);
    return task;
  }

  async update(owner: UserId, id: TaskId, input: Partial<TaskInput>): Promise<Task> {
    const existing = await this.get(owner, id);
    validate(input, false);
    if (input.projectId !== undefined && input.projectId !== existing.projectId) await this.requireProject(owner, input.projectId);
    const updated: Task = {
      ...existing,
      ...(input.projectId !== undefined && { projectId: input.projectId }),
      ...(input.title !== undefined && { title: input.title.trim() }),
      ...(input.description !== undefined && { description: input.description }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.priority !== undefined && { priority: input.priority }),
      ...(input.dueDate !== undefined && { dueDate: input.dueDate }),
      updatedAt: this.clock.now(),
    };
    await this.tasks.save(updated);
    await this.reindex(updated);
    return updated;
  }

  /** The task made from a GitHub issue ("owner/name#12"), if any. */
  findByGitHubIssue(owner: UserId, ref: string): Promise<Task | null> {
    return this.tasks.findByGitHubIssue(owner, ref);
  }

  async get(owner: UserId, id: TaskId): Promise<Task> {
    const t = await this.tasks.findById(owner, id);
    if (!t) throw notFound("task");
    return t;
  }

  list(owner: UserId, filter: TaskFilter = {}, limit = 50, cursor?: string | null): Promise<Page<Task>> {
    return this.tasks.list(owner, filter, { limit: Math.min(Math.max(limit, 1), 200), cursor });
  }

  async delete(owner: UserId, id: TaskId): Promise<void> {
    await this.get(owner, id);
    await this.tasks.delete(owner, id);
    await this.index?.remove(owner, "task", id);
  }

  private async requireProject(owner: UserId, id: ProjectId) {
    if (!(await this.projects.findById(owner, id))) throw notFound("project");
  }

  private reindex(t: Task) {
    return this.index?.upsert(t.ownerId, { kind: "task", id: t.id, title: t.title, body: (t.description ?? "").slice(0, MAX_INDEXED_BODY), projectId: t.projectId });
  }
}

function validate(input: Partial<TaskInput>, creating: boolean) {
  if (creating && !input.projectId) throw invalid("projectId", "projectId is required");
  text("title", input.title, 200, creating || input.title !== undefined);
  text("description", input.description, 10_000);
  if (input.status !== undefined && !TASK_STATUSES.includes(input.status)) throw invalid("status", "unknown status");
  if (input.priority !== undefined && !TASK_PRIORITIES.includes(input.priority)) throw invalid("priority", "unknown priority");
  isoDate("dueDate", input.dueDate);
}
