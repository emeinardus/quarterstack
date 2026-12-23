// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query, Req } from "@nestjs/common";
import type { InboxItemId, InboxService, ProjectId } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { INBOX } from "../tokens";

const Capture = z.object({ text: z.string(), kind: z.enum(["thought", "link", "snippet"]).optional(), url: z.string().nullable().optional() });
const ToNote = z.object({ title: z.string().optional(), projectId: z.string().nullable().optional() });
const ToTask = z.object({ projectId: z.string(), title: z.string().optional() });

/** The inbox: capture first, sort later. */
@Controller("api/v1/inbox")
export class InboxController {
  constructor(@Inject(INBOX) private readonly inbox: InboxService) {}

  /** `handled=true` lists what was already sorted. */
  @Get()
  list(@Req() req: AuthedRequest, @Query("handled") handled?: string, @Query("limit") limit?: string) {
    return this.inbox.list(currentUser(req).id, handled !== "true", limit ? Number(limit) || 100 : 100);
  }

  @Post()
  capture(@Req() req: AuthedRequest, @Body() body: unknown) {
    return this.inbox.capture(currentUser(req).id, parse(Capture, body));
  }

  @Post(":id/note")
  @HttpCode(201)
  async toNote(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(ToNote, body ?? {});
    return this.inbox.toNote(currentUser(req).id, id as InboxItemId, { title: b.title, projectId: b.projectId as ProjectId | null | undefined });
  }

  @Post(":id/task")
  @HttpCode(201)
  async toTask(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(ToTask, body);
    return this.inbox.toTask(currentUser(req).id, id as InboxItemId, { projectId: b.projectId as ProjectId, title: b.title });
  }

  @Post(":id/bookmark")
  @HttpCode(201)
  toBookmark(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.inbox.toBookmark(currentUser(req).id, id as InboxItemId);
  }

  @Post(":id/archive")
  @HttpCode(204)
  async archive(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.inbox.archive(currentUser(req).id, id as InboxItemId);
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.inbox.delete(currentUser(req).id, id as InboxItemId);
  }
}
