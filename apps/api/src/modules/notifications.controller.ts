// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Get, HttpCode, Inject, Patch, Post, Query, Req } from "@nestjs/common";
import type { NotificationService } from "@quarterdeck/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { NOTIFICATIONS, NOTIFICATION_INFO } from "../tokens";

export interface NotificationInfo {
  /** The configured mail driver, never its credentials. */
  mailDriver: "log" | "smtp" | "postmark" | "resend";
  /** False for "log": e-mails are only noted, not sent. */
  mailSends: boolean;
  language: "de" | "en";
}

const ReadBody = z.object({ ids: z.array(z.string().max(40)).max(200).optional() });
const PrefBody = z.object({ category: z.string().max(60), channel: z.string().max(20), enabled: z.boolean() });

@Controller("api/v1/notifications")
export class NotificationsController {
  constructor(
    @Inject(NOTIFICATIONS) private readonly notifications: NotificationService,
    @Inject(NOTIFICATION_INFO) private readonly info: NotificationInfo,
  ) {}

  @Get()
  list(@Req() req: AuthedRequest, @Query("unread") unread?: string, @Query("limit") limit?: string) {
    return this.notifications.list(currentUser(req).id as never, { unreadOnly: unread === "true", limit: limit ? Number(limit) || 50 : 50 });
  }

  /** `{ids}` marks those read, no `ids` marks all. */
  @Post("read")
  @HttpCode(200)
  async read(@Req() req: AuthedRequest, @Body() body: unknown) {
    return { unread: await this.notifications.markRead(currentUser(req).id as never, parse(ReadBody, body ?? {}).ids) };
  }

  @Get("preferences")
  async preferences(@Req() req: AuthedRequest) {
    return { ...this.info, categories: await this.notifications.preferences(currentUser(req).id as never) };
  }

  @Patch("preferences")
  async setPreference(@Req() req: AuthedRequest, @Body() body: unknown) {
    const b = parse(PrefBody, body);
    return { ...this.info, categories: await this.notifications.setPreference(currentUser(req).id as never, b.category, b.channel, b.enabled) };
  }

  @Post("test-email")
  @HttpCode(200)
  async testEmail(@Req() req: AuthedRequest) {
    return this.notifications.sendTest(currentUser(req).id as never);
  }

  @Get("deliveries")
  async deliveries(@Req() req: AuthedRequest, @Query("limit") limit?: string) {
    return { items: await this.notifications.deliveries(currentUser(req).id as never, limit ? Number(limit) || 20 : 20) };
  }
}
