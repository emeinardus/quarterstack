// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Put, Query, Req } from "@nestjs/common";
import type { NotificationService, SnippetId, SnippetService, StandupHistoryService, StandupService } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { NOTIFICATIONS, SNIPPETS, STANDUP, STANDUP_HISTORY } from "../tokens";

const Snippet = z.object({ title: z.string(), command: z.string(), projectId: z.string().nullable().optional() });
const Focus = z.object({ minutes: z.number().nullable() });

/** Snippets, the focus block and the standup summary. */
@Controller("api/v1")
export class DailyWorkController {
  constructor(
    @Inject(SNIPPETS) private readonly snippets: SnippetService,
    @Inject(NOTIFICATIONS) private readonly notifications: NotificationService,
    @Inject(STANDUP) private readonly standups: StandupService,
    @Inject(STANDUP_HISTORY) private readonly history: StandupHistoryService,
  ) {}

  @Get("snippets")
  list(@Req() req: AuthedRequest) {
    return this.snippets.list(currentUser(req).id);
  }

  @Post("snippets")
  create(@Req() req: AuthedRequest, @Body() body: unknown) {
    return this.snippets.create(currentUser(req).id, parse(Snippet, body));
  }

  @Patch("snippets/:id")
  update(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.snippets.update(currentUser(req).id, id as SnippetId, parse(Snippet, body));
  }

  @Delete("snippets/:id")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.snippets.delete(currentUser(req).id, id as SnippetId);
  }

  @Get("focus")
  focus(@Req() req: AuthedRequest) {
    return this.notifications.focus(currentUser(req).id);
  }

  @Put("focus")
  setFocus(@Req() req: AuthedRequest, @Body() body: unknown) {
    return this.notifications.setFocus(currentUser(req).id, parse(Focus, body).minutes);
  }

  @Get("reports/standup")
  standup(@Req() req: AuthedRequest, @Query("since") since?: string) {
    return this.standups.since(currentUser(req).id, since || "24h");
  }

  /** Day by day, saved. `before` goes further back, `refresh=true` looks at today again. */
  @Get("reports/standup/days")
  standupDays(@Req() req: AuthedRequest, @Query("days") days?: string, @Query("before") before?: string, @Query("refresh") refresh?: string) {
    return this.history.list(currentUser(req).id, { days: days === undefined ? undefined : Number(days), before, refresh: refresh === "true" });
  }
}
