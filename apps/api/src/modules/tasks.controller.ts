// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { TASK_PRIORITIES, TASK_STATUSES, type ProjectId, type TaskId, type TaskPriority, type TaskService, type TaskStatus } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { TASKS } from "../tokens";

const TaskBody = z.object({
  projectId: z.string().min(1),
  title: z.string(),
  description: z.string().nullable().optional(),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  dueDate: z.string().nullable().optional(),
});

const only = <T extends string>(csv: string | undefined, allowed: readonly T[]): T[] | undefined =>
  csv ? csv.split(",").filter((s): s is T => (allowed as readonly string[]).includes(s)) : undefined;

@Controller("api/v1/tasks")
export class TasksController {
  constructor(@Inject(TASKS) private readonly tasks: TaskService) {}

  @Get()
  list(
    @Req() req: AuthedRequest,
    @Query("project") project?: string,
    @Query("status") status?: string,
    @Query("priority") priority?: string,
    @Query("due_before") dueBefore?: string,
    @Query("limit") limit?: string,
    @Query("cursor") cursor?: string,
  ) {
    return this.tasks.list(
      currentUser(req).id,
      {
        projectId: project as ProjectId | undefined,
        status: only<TaskStatus>(status, TASK_STATUSES),
        priority: only<TaskPriority>(priority, TASK_PRIORITIES),
        dueBefore: dueBefore && /^\d{4}-\d{2}-\d{2}$/.test(dueBefore) ? dueBefore : undefined,
      },
      Number(limit ?? 50),
      cursor ?? null,
    );
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() body: unknown) {
    const input = parse(TaskBody, body);
    return this.tasks.create(currentUser(req).id, { ...input, projectId: input.projectId as ProjectId });
  }

  @Get(":id")
  get(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.tasks.get(currentUser(req).id, id as TaskId);
  }

  @Patch(":id")
  update(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    const input = parse(TaskBody.partial(), body);
    return this.tasks.update(currentUser(req).id, id as TaskId, { ...input, projectId: input.projectId as ProjectId | undefined });
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.tasks.delete(currentUser(req).id, id as TaskId);
  }
}
