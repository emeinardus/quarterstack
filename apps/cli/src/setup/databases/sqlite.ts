// SPDX-License-Identifier: AGPL-3.0-only
import { dirname, join, resolve } from "node:path";
import type { DatabaseOption } from "../types";

export const sqlite: DatabaseOption = {
  id: "sqlite",
  label: "SQLite file (single server, no extra service)",
  serverlessCapable: false,
  async collect({ prompt, envFile }) {
    const path = await prompt.ask("Path of the database file", join(dirname(resolve(envFile)), "quarterdeck.db"));
    return `sqlite://${path.startsWith("/") ? path : `/${path}`}`;
  },
};
