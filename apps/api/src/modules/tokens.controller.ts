// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req } from "@nestjs/common";
import { API_TOKEN_SCOPES, type ApiTokenId, type ApiTokenService } from "@quarterstack/core";
import { z } from "zod";
import { currentUser, RecentConfirmation, SessionOnly, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import { API_TOKENS } from "../tokens";

const Create = z.object({ name: z.string(), scope: z.enum(API_TOKEN_SCOPES), expiresInDays: z.number().nullable().optional() });

/** Personal access tokens. Only a signed-in browser session may manage them, never a token itself. */
@SessionOnly()
@Controller("api/v1/tokens")
export class TokensController {
  constructor(@Inject(API_TOKENS) private readonly tokens: ApiTokenService) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    return { items: await this.tokens.list(currentUser(req).id) };
  }

  /** The token itself is in this answer and nowhere else, ever. */
  @RecentConfirmation()
  @Post()
  @HttpCode(201)
  create(@Req() req: AuthedRequest, @Body() body: unknown) {
    return this.tokens.create(currentUser(req).id, parse(Create, body));
  }

  @Delete(":id")
  @HttpCode(204)
  async revoke(@Req() req: AuthedRequest, @Param("id") id: string) {
    await this.tokens.revoke(currentUser(req).id, id as ApiTokenId);
  }
}
