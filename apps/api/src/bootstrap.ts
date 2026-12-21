// SPDX-License-Identifier: AGPL-3.0-only
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { loadConfig } from "@quarterdeck/config";
import { createDb, migrateToLatest } from "@quarterdeck/db";
import { createApp } from "./create-app";
import { createLogger, type AppLogger } from "./logger";
import { SetupService } from "./setup/setup.service";

export interface Booted {
  app: INestApplication;
  log: AppLogger;
  mode: "ready" | "setup";
  port: number;
  setupCode?: string;
}

/**
 * Builds the application from the configuration. Shared by the long-running server (main.ts)
 * and serverless platforms (serverless.ts), so both behave the same.
 */
export async function bootstrap(options: { platformOwnsEnv?: boolean } = {}): Promise<Booted> {
  const loaded = loadConfig();
  const webDir = process.env.QD_WEB_DIR ?? join(__dirname, "../../web/dist");
  const port = Number(process.env.PORT ?? 8080);

  if (loaded.status === "invalid") {
    const log = createLogger();
    for (const e of loaded.errors) log.error({ key: e.key }, e.message);
    throw new Error(`${loaded.errors.length} configuration error(s): ${loaded.errors.map((e) => e.key).join(", ")}`);
  }

  if (loaded.status === "setup") {
    const log = createLogger();
    log.warn({ missing: loaded.missing }, "Quarterdeck is not configured yet and runs in setup mode.");
    if (options.platformOwnsEnv) {
      const app = await createApp({ runtime: { mode: "setup", envFile: loaded.envFile, webDir: null, missing: loaded.missing, configureVia: "environment" }, logger: log });
      return { app, log, mode: "setup", port };
    }
    const setup = new SetupService(loaded.envFile);
    const app = await createApp({ runtime: { mode: "setup", envFile: loaded.envFile, webDir }, logger: log, setup });
    return { app, log, mode: "setup", port, setupCode: setup.code };
  }

  const config = loaded.config;
  const log = createLogger(config.LOG_LEVEL, config.LOG_DESTINATION);
  for (const w of loaded.warnings) log.warn({ key: w.key }, w.message);
  const db = createDb(config.DATABASE_URL, { serverless: options.platformOwnsEnv });
  if (config.DATABASE_MIGRATE_ON_START) {
    // Kysely's migrator takes a lock, so concurrent cold starts migrate only once.
    const result = await migrateToLatest(db);
    for (const r of result.results ?? []) log.info({ migration: r.migrationName, status: r.status }, "migration");
  }
  const app = await createApp({ runtime: { mode: "ready", config, db, envFile: loaded.envFile, webDir: options.platformOwnsEnv ? null : webDir }, logger: log });
  if (config.LOG_REQUESTS) {
    (app.getHttpAdapter().getInstance() as import("express").Express).use((req, res, next) => {
      const start = process.hrtime.bigint();
      res.on("finish", () => log.info({ method: req.method, path: req.path, status: res.statusCode, ms: Number(process.hrtime.bigint() - start) / 1e6 }, "request"));
      next();
    });
  }
  return { app, log, mode: "ready", port: config.PORT };
}
