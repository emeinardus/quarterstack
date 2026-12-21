// SPDX-License-Identifier: AGPL-3.0-only
import { join } from "node:path";
import { loadConfig, redactUrl } from "@quarterdeck/config";
import { createDb, migrateToLatest } from "@quarterdeck/db";
import { createApp } from "./create-app";
import { createLogger } from "./logger";
import { SetupService } from "./setup/setup.service";
import { VERSION } from "./runtime";

async function main() {
  const loaded = loadConfig();
  const webDir = process.env.QD_WEB_DIR ?? join(__dirname, "../../web/dist");

  if (loaded.status === "invalid") {
    const log = createLogger();
    for (const e of loaded.errors) log.error({ key: e.key }, e.message);
    log.fatal(`${loaded.errors.length} configuration error(s). Fix them in ${loaded.envFile} or run \`qd config check\`.`);
    process.exit(1);
  }

  if (loaded.status === "setup") {
    const log = createLogger();
    const setup = new SetupService(loaded.envFile);
    const app = await createApp({ runtime: { mode: "setup", envFile: loaded.envFile, webDir }, logger: log, setup });
    const port = Number(process.env.PORT ?? 8080);
    await app.listen(port);
    log.warn({ missing: loaded.missing }, "Quarterdeck is not configured yet and runs in setup mode.");
    // The code is the only secret printed on purpose: it unlocks the wizard once.
    log.warn(`Setup-Code: ${setup.code}  (open the instance in your browser and enter this code)`);
    return;
  }

  const config = loaded.config;
  const log = createLogger(config.LOG_LEVEL);
  for (const w of loaded.warnings) log.warn({ key: w.key }, w.message);

  const db = createDb(config.DATABASE_URL);
  if (config.DATABASE_MIGRATE_ON_START) {
    const result = await migrateToLatest(db);
    for (const r of result.results ?? []) log.info({ migration: r.migrationName, status: r.status }, "migration");
  }

  const app = await createApp({ runtime: { mode: "ready", config, db, envFile: loaded.envFile, webDir }, logger: log });
  app.enableShutdownHooks();
  await app.listen(config.PORT);
  log.info({ version: VERSION, url: config.QD_PUBLIC_URL, database: redactUrl(config.DATABASE_URL), dialect: db.dialect }, "Quarterdeck started");
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
