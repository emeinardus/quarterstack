// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from "@nestjs/common";
import type { AreaId, AreaService } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { AREAS } from "../tokens";

const AreaBody = z.object({ name: z.string() });

@Controller("api/v1/areas")
export class AreasController {
  constructor(@Inject(AREAS) private readonly areas: AreaService) {}

  @Get()
  list(@Req() req: AuthedRequest) {
    return this.areas.list(currentUser(req).id);
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() body: unknown) {
    return this.areas.create(currentUser(req).id, parse(AreaBody, body));
  }

  @Patch(":id")
  rename(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.areas.rename(currentUser(req).id, id as AreaId, parse(AreaBody, body).name);
  }
}
