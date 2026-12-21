// SPDX-License-Identifier: AGPL-3.0-only
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { updateEnvFile } from "@quarterdeck/config";
import type { BackendTarget } from "../types";

/** Own server, VM or Docker host: the configuration goes into quarterdeck.env next to the instance. */
export const server: BackendTarget = {
  id: "server",
  label: "Own server or Docker host (writes quarterdeck.env)",
  serverless: false,
  servesWebApp: true,
  async prepare() {
    return { apply: async (values, { envFile }) => {
    const existing = existsSync(envFile) ? readFileSync(envFile, "utf8") : "# Quarterdeck configuration, written by qd setup\n";
    writeFileSync(envFile, updateEnvFile(existing, values), { mode: 0o600 });
    return [`Wrote ${envFile} (mode 600).`, "Start the instance, e.g. `docker compose up -d` or `node apps/api/dist/main.js`."];
    } };
  },
};
