// SPDX-License-Identifier: AGPL-3.0-only
import { bootstrap } from "./bootstrap";
import { VERSION } from "./runtime";

/** Long-running server: Docker, VPS, local development. */
async function main() {
  const { app, log, mode, port, setupCode, startScheduler } = await bootstrap();
  if (mode === "ready") app.enableShutdownHooks();
  await app.listen(port);
  startScheduler?.();
  if (setupCode) {
    // The code is the only secret printed on purpose: it unlocks the wizard once.
    log.warn(`Setup-Code: ${setupCode}  (open the instance in your browser and enter this code)`);
  } else {
    log.info({ version: VERSION, port }, "Quarterstack started");
  }
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
