// SPDX-License-Identifier: AGPL-3.0-only
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnvFile, updateEnvFile } from "@quarterdeck/config";
import type { BackendTarget } from "../types";

/** Own server, VM or Docker host: the configuration goes into quarterdeck.env next to the instance. */
export const server: BackendTarget = {
  id: "server",
  label: "Own server or Docker host (writes quarterdeck.env)",
  serverless: false,
  servesWebApp: true,
  keepsRunning: true,
  async prepare({ envFile }) {
    const existing = existsSync(envFile) ? parseEnvFile(readFileSync(envFile, "utf8")) : {};
    const setElsewhere = Object.keys(existing).filter((k) => k.endsWith("_FILE") && existing[k]).map((k) => k.slice(0, -5));
    return { existing, setElsewhere, apply: async (values, { envFile }) => {
    const existing = existsSync(envFile) ? readFileSync(envFile, "utf8") : "# Quarterdeck configuration, written by qd setup\n";
    const backup = existsSync(envFile);
    if (backup) copyFileSync(envFile, `${envFile}.bak`);
    writeFileSync(envFile, updateEnvFile(existing, values), { mode: 0o600 });
    return [
      `Wrote ${envFile} (mode 600).${backup ? ` The file before is ${envFile}.bak.` : ""}`,
      "Start the instance, e.g. `docker compose up -d` or `node apps/api/dist/main.js`. If it runs already, restart it: `docker compose restart quarterdeck`.",
    ];
    } };
  },
};
