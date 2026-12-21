// SPDX-License-Identifier: AGPL-3.0-only
import { Controller, Get, Inject } from "@nestjs/common";
import { RUNTIME } from "../tokens";
import { Public } from "./auth.guard";
import { VERSION, type Runtime } from "../runtime";

export function publicMeta(runtime: Runtime) {
  if (runtime.mode === "setup") {
    return {
      version: VERSION,
      apiVersion: "1",
      setupMode: true,
      configureVia: runtime.configureVia ?? "wizard",
      ...(runtime.configureVia === "environment" && { missing: runtime.missing ?? [] }),
      features: {},
    };
  }
  const c = runtime.config;
  return {
    version: VERSION,
    apiVersion: "1",
    setupMode: false,
    features: {
      github: !!c.GITHUB_CLIENT_ID,
      digest: true,
      reviews: c.REVIEW_RUNNER !== "off",
      cloudUsage: true,
      webPush: c.WEB_PUSH,
      signup: c.SIGNUP_MODE !== "closed",
    },
    drivers: { database: runtime.db.dialect, queue: c.QUEUE_DRIVER, mail: c.MAIL_DRIVER, storage: c.STORAGE_DRIVER, githubAuth: c.GITHUB_AUTH_MODE },
    sourceUrl: c.QD_SOURCE_URL,
  };
}

@Public()
@Controller("api/v1")
export class MetaController {
  constructor(@Inject(RUNTIME) private readonly runtime: Runtime) {}

  @Get("meta")
  meta() {
    return publicMeta(this.runtime);
  }
}
