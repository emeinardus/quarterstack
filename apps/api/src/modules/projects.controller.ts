// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { PROJECT_STATUSES, type AreaId, type ProjectId, type ProjectService, type ProjectStatus } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { PROJECTS } from "../tokens";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD").nullable();
const ProjectBody = z.object({
  name: z.string(),
  description: z.string().max(2000).nullable().optional(),
  status: z.enum(PROJECT_STATUSES).optional(),
  areaId: z.string().nullable().optional(),
  startDate: date.optional(),
  targetDate: date.optional(),
});

@Controller("api/v1/projects")
export class ProjectsController {
  constructor(@Inject(PROJECTS) private readonly projects: ProjectService) {}

  @Get()
  list(@Req() req: AuthedRequest, @Query("status") status?: string, @Query("area") area?: string, @Query("limit") limit?: string, @Query("cursor") cursor?: string) {
    const statuses = status?.split(",").filter((s): s is ProjectStatus => (PROJECT_STATUSES as readonly string[]).includes(s));
    return this.projects.list(currentUser(req).id, { status: statuses, areaId: area as AreaId | undefined }, Number(limit ?? 50), cursor ?? null);
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() body: unknown) {
    const input = parse(ProjectBody, body);
    return this.projects.create(currentUser(req).id, { ...input, areaId: (input.areaId ?? null) as AreaId | null });
  }

  @Get(":id")
  get(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.projects.get(currentUser(req).id, id as ProjectId);
  }

  @Patch(":id")
  update(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    const input = parse(ProjectBody.partial(), body);
    return this.projects.update(currentUser(req).id, id as ProjectId, { ...input, areaId: input.areaId as AreaId | null | undefined });
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.projects.delete(currentUser(req).id, id as ProjectId);
  }
}
