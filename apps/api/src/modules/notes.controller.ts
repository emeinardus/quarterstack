// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import type { NoteId, NoteService, ProjectId } from "@quarterdeck/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { NOTES } from "../tokens";

const NoteBody = z.object({
  title: z.string(),
  body: z.string().optional(),
  projectId: z.string().nullable().optional(),
});

@Controller("api/v1/notes")
export class NotesController {
  constructor(@Inject(NOTES) private readonly notes: NoteService) {}

  @Get()
  list(@Req() req: AuthedRequest, @Query("project") project?: string, @Query("limit") limit?: string, @Query("cursor") cursor?: string) {
    return this.notes.list(currentUser(req).id, { projectId: project as ProjectId | undefined }, Number(limit ?? 50), cursor ?? null);
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() body: unknown) {
    const input = parse(NoteBody, body);
    return this.notes.create(currentUser(req).id, { ...input, projectId: input.projectId as ProjectId | null | undefined });
  }

  @Get(":id")
  get(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.notes.get(currentUser(req).id, id as NoteId);
  }

  @Patch(":id")
  update(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    const input = parse(NoteBody.partial(), body);
    return this.notes.update(currentUser(req).id, id as NoteId, { ...input, projectId: input.projectId as ProjectId | null | undefined });
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.notes.delete(currentUser(req).id, id as NoteId);
  }
}
