// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Headers, HttpCode, Inject, Post } from "@nestjs/common";
import { SETUP } from "../tokens";
import type { SetupInput, SetupService } from "./setup.service";

/** Only mounted in setup mode. All routes except unlock need the token returned by unlock. */
@Controller("api/v1/setup")
export class SetupController {
  constructor(
    @Inject(SETUP) private readonly setup: SetupService,
    @Inject("ON_SETUP_COMPLETE") private readonly onComplete: () => void,
  ) {}

  @Post("unlock")
  @HttpCode(200)
  unlock(@Body() body: { code?: string }) {
    return { token: this.setup.unlock(String(body?.code ?? "")) };
  }

  @Post("test/db")
  @HttpCode(200)
  testDb(@Headers("x-setup-token") token: string | undefined, @Body() body: { databaseUrl?: string }) {
    this.setup.assertToken(token);
    return this.setup.testDatabase(String(body?.databaseUrl ?? ""));
  }

  @Post("complete")
  @HttpCode(200)
  complete(@Headers("x-setup-token") token: string | undefined, @Body() body: SetupInput) {
    this.setup.assertToken(token);
    const result = this.setup.complete(body);
    // Restart after the response is flushed; Docker's restart policy brings the instance back in normal mode.
    setTimeout(this.onComplete, 300);
    return { ...result, restarting: true };
  }
}
