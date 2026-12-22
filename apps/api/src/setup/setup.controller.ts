// SPDX-License-Identifier: AGPL-3.0-only
import { Body, Controller, Headers, HttpCode, Inject, Post } from "@nestjs/common";
import { SETUP } from "../tokens";
import type { SetupInput, SetupService } from "./setup.service";

/** Without a process manager somebody has to start the server again by hand. */
const restarts = process.env.QD_SUPERVISED === "1";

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
    return { token: this.setup.unlock(String(body?.code ?? "")), sqliteUrl: this.setup.sqliteUrl, restarts };
  }

  @Post("test/db")
  @HttpCode(200)
  testDb(@Headers("x-setup-token") token: string | undefined, @Body() body: { databaseUrl?: string }) {
    this.setup.assertToken(token);
    return this.setup.testDatabase(String(body?.databaseUrl ?? ""));
  }

  @Post("complete")
  @HttpCode(200)
  async complete(@Headers("x-setup-token") token: string | undefined, @Body() body: SetupInput) {
    this.setup.assertToken(token);
    const result = await this.setup.complete(body);
    // The process ends after the response is flushed; a process manager such as Docker brings it back in normal mode.
    setTimeout(this.onComplete, 300);
    return { ...result, restarting: restarts };
  }
}
