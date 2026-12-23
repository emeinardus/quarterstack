// SPDX-License-Identifier: AGPL-3.0-only
import { firstAccountCode, type NotificationService } from "@quarterstack/core";
import { NOTIFICATIONS } from "./tokens";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { loadConfig } from "@quarterstack/config";
import { createDb, migrateToLatest, SqlUserRepository } from "@quarterstack/db";
import type { CloudUsageService, DigestService, ReviewService, StandupHistoryService } from "@quarterstack/core";
import { createApp } from "./create-app";
import { createLogger, type AppLogger } from "./logger";
import { CLOUD, DIGEST, REVIEWS, STANDUP_HISTORY } from "./tokens";
import { loadUsagePlugins } from "./usage/plugins";
import { SetupService } from "./setup/setup.service";

export interface Booted {
  app: INestApplication;
  log: AppLogger;
  mode: "ready" | "setup";
  port: number;
  setupCode?: string;
  /** Starts the once-a-minute check for due digests; null when SCHEDULER=off. Call once the server listens. */
  startScheduler?: (() => void) | null;
}

/**
 * Builds the application from the configuration. Shared by the long-running server (main.ts)
 * and serverless platforms (serverless.ts), so both behave the same.
 */
export async function bootstrap(options: { platformOwnsEnv?: boolean } = {}): Promise<Booted> {
  const loaded = loadConfig();
  const webDir = process.env.QS_WEB_DIR ?? join(__dirname, "../../web/dist");
  const port = Number(process.env.PORT ?? 8080);

  if (loaded.status === "invalid") {
    const log = createLogger();
    for (const e of loaded.errors) log.error({ key: e.key }, e.message);
    throw new Error(`${loaded.errors.length} configuration error(s): ${loaded.errors.map((e) => e.key).join(", ")}`);
  }

  if (loaded.status === "setup") {
    const log = createLogger();
    log.warn({ missing: loaded.missing }, "Quarterstack is not configured yet and runs in setup mode.");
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
  const db = createDb(config.DATABASE_URL, { serverless: options.platformOwnsEnv, onConnectionLost: (err) => log.warn({ code: (err as NodeJS.ErrnoException).code ?? err.name }, "lost a database connection; the next query opens a new one") });
  if (config.DATABASE_MIGRATE_ON_START) {
    // Kysely's migrator takes a lock, so concurrent cold starts migrate only once.
    const result = await migrateToLatest(db);
    for (const r of result.results ?? []) log.info({ migration: r.migrationName, status: r.status }, "migration");
  }
  if (config.SIGNUP_MODE !== "closed" && (await new SqlUserRepository(db).count()) === 0) {
    // Printed on purpose, like the code of the setup wizard: whoever can read the log may create the first account.
    log.warn(`Setup-Code: ${firstAccountCode(config.SESSION_SECRET)}  (needed once, for the first account, which becomes admin)`);
  }
  const usageProviders = await loadUsagePlugins(config.QS_PLUGINS);
  const app = await createApp({ usageProviders, runtime: { mode: "ready", config, db, envFile: loaded.envFile, webDir: options.platformOwnsEnv ? null : webDir, platformOwnsEnv: options.platformOwnsEnv === true }, logger: log });
  if (config.LOG_REQUESTS) {
    (app.getHttpAdapter().getInstance() as import("express").Express).use((req, res, next) => {
      const start = process.hrtime.bigint();
      res.on("finish", () => log.info({ method: req.method, path: req.path, status: res.statusCode, ms: Number(process.hrtime.bigint() - start) / 1e6 }, "request"));
      next();
    });
  }
  const digest = app.get<DigestService>(DIGEST, { strict: false });
  const standup = app.get<StandupHistoryService>(STANDUP_HISTORY, { strict: false });
  const cloud = app.get<CloudUsageService>(CLOUD, { strict: false });
  if (config.REVIEW_RUNNER !== "off") {
    // Reviews run inside this process: interrupted runs are marked, runs that were waiting go on.
    await app.get<ReviewService>(REVIEWS, { strict: false }).recover().catch((err) => log.warn({ reason: err instanceof Error ? err.name : "error" }, "review recovery failed"));
  }
  const startScheduler =
    config.SCHEDULER === "internal"
      ? () => {
          let running = false;
          const timer = setInterval(() => {
            if (running) return; // a slow run is never overlapped by the next minute
            running = true;
            app
              .get<NotificationService>(NOTIFICATIONS, { strict: false })
              .releaseHeld()
              .catch((err) => log.warn({ reason: err instanceof Error ? err.name : "error" }, "sending held mails failed"))
              .then(() => digest.runDue())
              .catch((err) => log.warn({ reason: err instanceof Error ? err.name : "error" }, "digest check failed"))
              .then(() => standup.saveDue())
              .catch((err) => log.warn({ reason: err instanceof Error ? err.name : "error" }, "saving the day for the standup failed"))
              .then(() => cloud.syncDue())
              .catch((err) => log.warn({ reason: err instanceof Error ? err.name : "error" }, "usage sync failed"))
              .finally(() => (running = false));
          }, 60_000);
          timer.unref();
        }
      : null;
  return { app, log, mode: "ready", port: config.PORT, startScheduler };
}
