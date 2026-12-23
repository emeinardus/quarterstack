// SPDX-License-Identifier: AGPL-3.0-only
import { Controller, Get, Inject, Query, Req } from "@nestjs/common";
import type { DashboardService, ProjectId } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { DASHBOARD } from "../tokens";

const Filter = z.object({ project: z.string().max(40).optional(), source: z.enum(["github", "task", "note"]).optional() });

@Controller("api/v1/dashboard")
export class DashboardController {
  constructor(@Inject(DASHBOARD) private readonly dashboard: DashboardService) {}

  @Get()
  get(@Req() req: AuthedRequest, @Query() query: unknown) {
    const { project, source } = parse(Filter, query);
    return this.dashboard.get(currentUser(req).id, { projectId: project as ProjectId | undefined, source });
  }
}
