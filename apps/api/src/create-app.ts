// SPDX-License-Identifier: AGPL-3.0-only
import "reflect-metadata";
import { Module, type DynamicModule, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { Express } from "express";
import { HealthController } from "./http/health.controller";
import { MetaController } from "./http/meta.controller";
import { ProblemFilter } from "./http/problem.filter";
import { mountFrontend } from "./http/frontend";
import { SetupController } from "./setup/setup.controller";
import type { SetupService } from "./setup/setup.service";
import type { AppLogger } from "./logger";
import type { Runtime } from "./runtime";
import { LOGGER, RUNTIME, SETUP } from "./tokens";

@Module({})
class RootModule {}

export interface AppDeps {
  runtime: Runtime;
  logger: AppLogger;
  setup?: SetupService;
  onSetupComplete?: () => void;
}

/** Composition root: picks controllers and adapters from the runtime state only. */
export async function createApp(deps: AppDeps): Promise<INestApplication> {
  const controllers: DynamicModule["controllers"] = [HealthController, MetaController];
  const providers: DynamicModule["providers"] = [
    { provide: RUNTIME, useValue: deps.runtime },
    { provide: LOGGER, useValue: deps.logger },
  ];

  // On platforms that own the environment (Vercel), nothing can be written: the wizard is not mounted.
  if (deps.runtime.mode === "setup" && deps.runtime.configureVia !== "environment") {
    if (!deps.setup) throw new Error("setup mode needs a SetupService");
    controllers.push(SetupController);
    providers.push({ provide: SETUP, useValue: deps.setup }, { provide: "ON_SETUP_COMPLETE", useValue: deps.onSetupComplete ?? (() => process.exit(0)) });
  }

  const module: DynamicModule = { module: RootModule, controllers, providers };
  const app = await NestFactory.create(module, { logger: false, bodyParser: true });
  app.useGlobalFilters(new ProblemFilter((err) => deps.logger.error({ err }, "unexpected error")));
  if (deps.runtime.mode === "ready" && deps.runtime.config.TRUST_PROXY) {
    (app.getHttpAdapter().getInstance() as Express).set("trust proxy", true);
  }
  // A separately hosted frontend needs CORS, also in setup mode so it can show what is missing.
  const corsList = deps.runtime.mode === "ready" ? deps.runtime.config.CORS_ORIGINS : (process.env.CORS_ORIGINS ?? "");
  const origins = corsList.split(",").map((s) => s.trim()).filter(Boolean);
  if (origins.length) app.enableCors({ origin: origins, credentials: true });
  mountFrontend(app.getHttpAdapter().getInstance() as Express, deps.runtime);
  return app;
}
