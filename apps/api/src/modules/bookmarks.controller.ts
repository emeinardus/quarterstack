// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from "@nestjs/common";
import type { BookmarkId, BookmarkService } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { BOOKMARKS } from "../tokens";

const Create = z.object({ url: z.string(), title: z.string().nullable().optional(), description: z.string().nullable().optional() });
const Update = z.object({ title: z.string().optional(), description: z.string().nullable().optional() });

@Controller("api/v1/bookmarks")
export class BookmarksController {
  constructor(@Inject(BOOKMARKS) private readonly bookmarks: BookmarkService) {}

  @Get()
  list(@Req() req: AuthedRequest, @Query("limit") limit?: string, @Query("cursor") cursor?: string) {
    return this.bookmarks.list(currentUser(req).id, Number(limit ?? 50), cursor ?? null);
  }

  @Post()
  create(@Req() req: AuthedRequest, @Body() body: unknown) {
    return this.bookmarks.create(currentUser(req).id, parse(Create, body));
  }

  @Patch(":id")
  update(@Req() req: AuthedRequest, @Param("id") id: string, @Body() body: unknown) {
    return this.bookmarks.update(currentUser(req).id, id as BookmarkId, parse(Update, body));
  }

  /** Reads the page again. */
  @Post(":id/refresh")
  @HttpCode(200)
  refresh(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.bookmarks.refresh(currentUser(req).id, id as BookmarkId);
  }

  @Delete(":id")
  @HttpCode(204)
  async remove(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.bookmarks.delete(currentUser(req).id, id as BookmarkId);
  }
}
