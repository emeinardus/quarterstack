// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import { DomainError, type NotificationService, type PushService } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { NOTIFICATIONS, NOTIFICATION_INFO, PUSH } from "../tokens";

export interface NotificationInfo {
  /** The configured mail driver, never its credentials. */
  mailDriver: "log" | "smtp" | "postmark" | "resend";
  /** False for "log": e-mails are only noted, not sent. */
  mailSends: boolean;
  language: "de" | "en";
  /** Web push: off, or on with the public VAPID key browsers need. */
  push: { enabled: false } | { enabled: true; publicKey: string };
}

const ReadBody = z.object({ ids: z.array(z.string().max(40)).max(200).optional() });
const PushBody = z.object({
  endpoint: z.string().max(2048),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  userAgent: z.string().max(400).optional(),
});
const PrefBody = z.object({ category: z.string().max(60), channel: z.string().max(20), enabled: z.boolean() });

@Controller("api/v1/notifications")
export class NotificationsController {
  constructor(
    @Inject(NOTIFICATIONS) private readonly notifications: NotificationService,
    @Inject(NOTIFICATION_INFO) private readonly info: NotificationInfo,
    @Inject(PUSH) private readonly push: PushService | null,
  ) {}

  private pushService(): PushService {
    if (!this.push) throw new DomainError("conflict", "push messages are switched off on this instance (WEB_PUSH)");
    return this.push;
  }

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

  @Get("push")
  async pushInfo(@Req() req: AuthedRequest) {
    if (!this.push) return { enabled: false, subscriptions: [] };
    return { ...this.push.info(), subscriptions: await this.push.list(currentUser(req).id as never) };
  }

  /** The browser's `PushSubscription.toJSON()`; the endpoint must belong to an allowed push service. */
  @Post("push/subscriptions")
  async subscribe(@Req() req: AuthedRequest, @Body() body: unknown) {
    const b = parse(PushBody, body);
    return this.pushService().subscribe(currentUser(req).id as never, { endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth, userAgent: b.userAgent });
  }

  @Delete("push/subscriptions/:id")
  @HttpCode(204)
  async unsubscribe(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.pushService().unsubscribe(currentUser(req).id as never, id);
  }

  @Post("push/test")
  @HttpCode(200)
  async pushTest(@Req() req: AuthedRequest) {
    const text = this.info.language === "en" ? { title: "Quarterstack", body: "Push messages work on this device." } : { title: "Quarterstack", body: "Push-Nachrichten funktionieren auf diesem Gerät." };
    return this.pushService().test(currentUser(req).id as never, { ...text, link: null, tag: "qs-test" });
  }
}
