// SPDX-License-Identifier: AGPL-3.0-only
import { Controller, Get, Inject, Query, Req } from "@nestjs/common";
import { SEARCH_KINDS, type SearchKind, type SearchService } from "@quarterstack/core";
import { currentUser, type AuthedRequest } from "../http/auth.guard";
import { SEARCH } from "../tokens";

@Controller("api/v1/search")
export class SearchController {
  constructor(@Inject(SEARCH) private readonly search: SearchService) {}

  @Get()
  async find(@Req() req: AuthedRequest, @Query("q") q?: string, @Query("kind") kind?: string, @Query("limit") limit?: string) {
    const kinds = kind?.split(",").filter((k): k is SearchKind => (SEARCH_KINDS as readonly string[]).includes(k));
    return { items: await this.search.search(currentUser(req).id, q ?? "", { kinds, limit: limit ? Number(limit) : undefined }) };
  }
}
