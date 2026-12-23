// SPDX-License-Identifier: AGPL-3.0-only
import { timingSafeEqual } from "node:crypto";
import { Body, Controller, Delete, Get, HttpCode, HttpException, Inject, Param, Patch, Post, Req } from "@nestjs/common";
import { DomainError, type CloudAccountId, type CloudUsageService } from "@quarterstack/core";
import type { Request } from "express";
import { z } from "zod";
import { Public } from "../http/auth.guard";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { CLOUD, CRON_SECRET } from "../tokens";

const Create = z.object({
  provider: z.string(),
  name: z.string(),
  areaId: z.string().nullable().optional(),
  credentials: z.record(z.string()),
  limits: z.record(z.number()).optional(),
  periodStartDay: z.number().optional(),
});
const Patch_ = z.object({
  name: z.string().optional(),
  areaId: z.string().nullable().optional(),
  credentials: z.record(z.string().nullable()).optional(),
  limits: z.record(z.number().nullable()).optional(),
  periodStartDay: z.number().optional(),
  enabled: z.boolean().optional(),
});

/** Cloud accounts and their usage. The credentials go in and never come out. */
@Controller("api/v1/cloud")
export class CloudController {
  constructor(
    @Inject(CLOUD) private readonly cloud: CloudUsageService,
    @Inject(CRON_SECRET) private readonly cronSecret: string | null,
  ) {}

  @Get("providers")
  providers() {
    return { items: this.cloud.providers() };
  }

  @Get("accounts")
  async list(@Req() req: AuthedRequest) {
    return { items: await this.cloud.list(currentUser(req).id) };
  }

  @Post("accounts")
  @HttpCode(201)
  add(@Req() req: AuthedRequest, @Body() body: unknown) {
    return this.cloud.add(currentUser(req).id, parse(Create, body));
  }

  @Patch("accounts/:id")
  update(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.cloud.update(currentUser(req).id, id as CloudAccountId, parse(Patch_, body));
  }

  @Delete("accounts/:id")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.cloud.remove(currentUser(req).id, id as CloudAccountId);
  }

  @Post("accounts/:id/sync")
  sync(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.cloud.sync(currentUser(req).id, id as CloudAccountId);
  }
}

/** For an external cron on platforms without a long-running process. The secret is the only proof. */
@Controller("api/v1/internal/usage")
export class UsageCronController {
  constructor(
    @Inject(CLOUD) private readonly cloud: CloudUsageService,
    @Inject(CRON_SECRET) private readonly cronSecret: string | null,
  ) {}

  @Public()
  @Post("run")
  @HttpCode(200)
  run(@Req() req: Request) {
    return this.syncDue(req);
  }

  @Public()
  @Get("run")
  runGet(@Req() req: Request) {
    return this.syncDue(req);
  }

  private async syncDue(req: Request) {
    if (!this.cronSecret) throw new DomainError("not_found", "the usage endpoint is not switched on (set CRON_SECRET)");
    const given = /^Bearer (.+)$/.exec(req.header("authorization") ?? "")?.[1] ?? "";
    const a = Buffer.from(given);
    const b = Buffer.from(this.cronSecret);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpException({ error: "Unauthorized", message: "the cron secret does not match" }, 401);
    return this.cloud.syncDue();
  }
}
