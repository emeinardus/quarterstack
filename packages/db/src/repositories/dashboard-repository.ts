// SPDX-License-Identifier: AGPL-3.0-only
import { sql, type Selectable } from "kysely";
import type { DashboardRepository, ProjectId, Task, TaskCounts, TaskId, UserId } from "@quarterstack/core";
import { toDate, type Db } from "../connection";
import type { TasksTable } from "../schema";

const OPEN = ["open", "in_progress"];

export class SqlDashboardRepository implements DashboardRepository {
  constructor(private readonly db: Db) {}

  private tasks(owner: UserId, projectId?: ProjectId) {
    let q = this.db.kysely.selectFrom("tasks").where("owner_id", "=", owner);
    if (projectId) q = q.where("project_id", "=", projectId);
    return q;
  }

  async taskCounts(owner: UserId, today: string, projectId?: ProjectId): Promise<TaskCounts> {
    const r = await this.tasks(owner, projectId)
      .where("status", "in", OPEN as Selectable<TasksTable>["status"][])
      .select([
        sql<string | number>`count(*)`.as("open"),
        sql<string | number>`sum(case when due_date = ${today} then 1 else 0 end)`.as("due_today"),
        sql<string | number>`sum(case when due_date < ${today} then 1 else 0 end)`.as("overdue"),
      ])
      .executeTakeFirstOrThrow();
    return { open: Number(r.open), dueToday: Number(r.due_today ?? 0), overdue: Number(r.overdue ?? 0) };
  }

  async dueTasks(owner: UserId, today: string, limit: number, projectId?: ProjectId): Promise<Task[]> {
    const rows = await this.tasks(owner, projectId)
      .selectAll()
      .where("status", "in", OPEN as Selectable<TasksTable>["status"][])
      .where("due_date", "is not", null)
      .where("due_date", "<=", today)
      .orderBy("due_date")
      .orderBy("id")
      .limit(limit)
      .execute();
    return rows.map(toTask);
  }

  async recentTasks(owner: UserId, limit: number, projectId?: ProjectId): Promise<Task[]> {
    const rows = await this.tasks(owner, projectId).selectAll().orderBy("updated_at", "desc").orderBy("id", "desc").limit(limit).execute();
    return rows.map(toTask);
  }

  async recentNotes(owner: UserId, limit: number, projectId?: ProjectId) {
    let q = this.db.kysely.selectFrom("notes").select(["id", "title", "project_id", "created_at", "updated_at"]).where("owner_id", "=", owner);
    if (projectId) q = q.where("project_id", "=", projectId);
    const rows = await q.orderBy("updated_at", "desc").orderBy("id", "desc").limit(limit).execute();
    return rows.map((r) => ({ id: r.id as string, title: r.title, projectId: r.project_id as ProjectId | null, createdAt: toDate(r.created_at), updatedAt: toDate(r.updated_at) }));
  }
}

function toTask(r: Selectable<TasksTable>): Task {
  return {
    id: r.id as TaskId,
    ownerId: r.owner_id as UserId,
    projectId: r.project_id as ProjectId,
    title: r.title,
    description: r.description,
    status: r.status as Task["status"],
    priority: r.priority as Task["priority"],
    dueDate: r.due_date,
    githubIssueId: r.github_issue_id,
    createdAt: toDate(r.created_at),
    updatedAt: toDate(r.updated_at),
  };
}
