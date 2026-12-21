// SPDX-License-Identifier: AGPL-3.0-only
import { Controller, Get, HttpException, Inject } from "@nestjs/common";
import { sql } from "kysely";
import { RUNTIME } from "../tokens";
import { Public } from "./auth.guard";
import type { Runtime } from "../runtime";

@Public()
@Controller()
export class HealthController {
  constructor(@Inject(RUNTIME) private readonly runtime: Runtime) {}

  @Get("healthz")
  health() {
    return { status: "ok" };
  }

  @Get("readyz")
  async ready() {
    if (this.runtime.mode === "setup") return { status: "setup" };
    try {
      await sql`select 1`.execute(this.runtime.db.kysely);
      return { status: "ok" };
    } catch {
      throw new HttpException({ error: "Service Unavailable", message: "database not reachable" }, 503);
    }
  }
}
