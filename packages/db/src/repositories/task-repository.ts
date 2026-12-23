// SPDX-License-Identifier: AGPL-3.0-only
import type { Page, PageRequest, ProjectId, Task, TaskFilter, TaskId, TaskPriority, TaskRepository, TaskStatus, UserId } from "@quarterstack/core";
import type { Selectable } from "kysely";
import { toDate, type Db } from "../connection";
import type { TasksTable } from "../schema";

export class SqlTaskRepository implements TaskRepository {
  constructor(private readonly db: Db) {}

  async findById(owner: UserId, id: TaskId): Promise<Task | null> {
    const row = await this.db.kysely.selectFrom("tasks").selectAll().where("owner_id", "=", owner).where("id", "=", id).executeTakeFirst();
    return row ? toTask(row) : null;
  }

  async list(owner: UserId, filter: TaskFilter, page: PageRequest): Promise<Page<Task>> {
    let q = this.db.kysely.selectFrom("tasks").selectAll().where("owner_id", "=", owner);
    if (filter.projectId) q = q.where("project_id", "=", filter.projectId);
    if (filter.status?.length) q = q.where("status", "in", filter.status);
    if (filter.priority?.length) q = q.where("priority", "in", filter.priority);
    if (filter.dueBefore) q = q.where("due_date", "<=", filter.dueBefore);
    if (page.cursor) q = q.where("id", "<", page.cursor);
    const rows = await q.orderBy("id", "desc").limit(page.limit + 1).execute();
    const items = rows.slice(0, page.limit).map(toTask);
    return { items, nextCursor: rows.length > page.limit ? items[items.length - 1]!.id : null };
  }

  async save(t: Task): Promise<void> {
    const row = {
      id: t.id,
      owner_id: t.ownerId,
      project_id: t.projectId,
      title: t.title,
      description: t.description,
      status: t.status,
      priority: t.priority,
      due_date: t.dueDate,
      github_issue_id: t.githubIssueId,
      created_at: this.db.ts(t.createdAt),
      updated_at: this.db.ts(t.updatedAt),
    };
    const { id: _id, owner_id: _owner, created_at: _created, ...changes } = row;
    await this.db.kysely.insertInto("tasks").values(row).onConflict((oc) => oc.column("id").doUpdateSet(changes)).execute();
  }

  async findByGitHubIssue(owner: UserId, ref: string): Promise<Task | null> {
    const row = await this.db.kysely.selectFrom("tasks").selectAll().where("owner_id", "=", owner).where("github_issue_id", "=", ref).executeTakeFirst();
    return row ? toTask(row) : null;
  }

  async delete(owner: UserId, id: TaskId): Promise<void> {
    await this.db.kysely.deleteFrom("tasks").where("owner_id", "=", owner).where("id", "=", id).execute();
  }
}

function toTask(r: Selectable<TasksTable>): Task {
  return {
    id: r.id as TaskId,
    ownerId: r.owner_id as UserId,
    projectId: r.project_id as ProjectId,
    title: r.title,
    description: r.description,
    status: r.status as TaskStatus,
    priority: r.priority as TaskPriority,
    dueDate: r.due_date,
    githubIssueId: r.github_issue_id,
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}
