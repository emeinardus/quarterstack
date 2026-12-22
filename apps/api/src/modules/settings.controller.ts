// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Get, HttpCode, Inject, Post, Put, Req } from "@nestjs/common";
import { z } from "zod";
import { currentUser, RecentConfirmation, SessionOnly, type AuthedRequest } from "../http/auth.guard";
import { parse } from "../http/validate";
import type { ConnectionResult, ConnectionTarget } from "../settings/connection-test";
import type { SettingsService } from "../settings/settings.service";
import { SETTINGS } from "../tokens";

const Test = z.object({ target: z.enum(["github", "oidc"]) });

const Change = z.object({
  set: z.record(z.string().max(8192)).optional(),
  clear: z.array(z.string().max(100)).max(50).optional(),
});

/** The instance configuration for admins, in a browser session only (access tokens are refused). */
@SessionOnly()
@Controller("api/v1/settings")
export class SettingsController {
  constructor(
    @Inject(SETTINGS) private readonly settings: SettingsService,
    @Inject("ON_RESTART") private readonly onRestart: () => void,
    @Inject("CONNECTION_TEST") private readonly connection: (target: ConnectionTarget) => Promise<ConnectionResult>,
  ) {}

  @Get()
  overview(@Req() req: AuthedRequest) {
    return this.settings.overview(currentUser(req));
  }

  @RecentConfirmation()
  @Put()
  async change(@Req() req: AuthedRequest, @Body() body: unknown) {
    const result = await this.settings.change(currentUser(req), parse(Change, body));
    return { ...result, overview: await this.settings.overview(currentUser(req)) };
  }

  /** Admins only, like everything here. */
  @RecentConfirmation()
  @Post("test")
  @HttpCode(200)
  async test(@Req() req: AuthedRequest, @Body() body: unknown) {
    this.settings.assertAdmin(currentUser(req));
    return this.connection(parse(Test, body).target);
  }

  /** Ends the process after the response; the process manager (Docker, systemd) starts it again with the new file. */
  @RecentConfirmation()
  @Post("restart")
  @HttpCode(202)
  restart(@Req() req: AuthedRequest) {
    this.settings.assertCanRestart(currentUser(req));
    setTimeout(this.onRestart, 300);
    return { restarting: true };
  }
}
