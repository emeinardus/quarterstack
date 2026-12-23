// SPDX-License-Identifier: AGPL-3.0-only
import { timingSafeEqual } from "node:crypto";
import { Body, Controller, Get, HttpCode, HttpException, Inject, Post, Put, Req } from "@nestjs/common";
import { DIGEST_CATCH_UP_MINUTES, DomainError, type DigestService, type NotificationService, type StandupHistoryService } from "@quarterstack/core";
import type { Request } from "express";
import { z } from "zod";
import { currentUser, Public, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { CRON_SECRET, DIGEST, DIGEST_INFO, NOTIFICATIONS, STANDUP_HISTORY } from "../tokens";

export interface DigestInfo {
  /** "internal": the server checks every minute. "external": a cron calls the endpoint. "off": nothing triggers it. */
  scheduler: "internal" | "external" | "off";
  mailSends: boolean;
}

const Body_ = z.object({
  enabled: z.boolean(),
  time: z.string().max(5),
  timezone: z.string().max(64),
  weekdays: z.array(z.number()).max(7),
});

const shape = (s: { enabled: boolean; time: string; timezone: string; weekdays: number[] }, info: DigestInfo) => ({
  enabled: s.enabled,
  time: s.time,
  timezone: s.timezone,
  weekdays: s.weekdays,
  scheduler: info.scheduler,
  catchUpMinutes: DIGEST_CATCH_UP_MINUTES,
  mailSends: info.mailSends,
});

@Controller("api/v1")
export class DigestController {
  constructor(
    @Inject(DIGEST) private readonly digest: DigestService,
    @Inject(DIGEST_INFO) private readonly info: DigestInfo,
    @Inject(CRON_SECRET) private readonly cronSecret: string | null,
    @Inject(NOTIFICATIONS) private readonly notifications: NotificationService,
    @Inject(STANDUP_HISTORY) private readonly standups: StandupHistoryService,
  ) {}

  @Get("digest")
  async get(@Req() req: AuthedRequest) {
    return shape(await this.digest.get(currentUser(req).id as never), this.info);
  }

  @Put("digest")
  async put(@Req() req: AuthedRequest, @Body() body: unknown) {
    return shape(await this.digest.update(currentUser(req).id as never, parse(Body_, body)), this.info);
  }

  /** What the digest would contain now. Nothing is sent. */
  @Get("digest/preview")
  preview(@Req() req: AuthedRequest) {
    return this.digest.preview(currentUser(req).id as never);
  }

  /** For an external cron: call it every minute. The secret is the only proof, so it is compared in constant time. */
  @Public()
  @Post("internal/digest/run")
  @HttpCode(200)
  run(@Req() req: Request) {
    return this.runDue(req);
  }

  /** The same, for cron services that can only send GET (Vercel cron, for example). */
  @Public()
  @Get("internal/digest/run")
  runGet(@Req() req: Request) {
    return this.runDue(req);
  }

  private async runDue(req: Request) {
    if (!this.cronSecret) throw new DomainError("not_found", "the digest endpoint is not switched on (set CRON_SECRET)");
    const given = /^Bearer (.+)$/.exec(req.header("authorization") ?? "")?.[1] ?? "";
    const a = Buffer.from(given);
    const b = Buffer.from(this.cronSecret);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpException({ error: "Unauthorized", message: "the cron secret does not match" }, 401);
    await this.notifications.releaseHeld();
    const result = await this.digest.runDue();
    await this.standups.saveDue();
    return result;
  }
}
