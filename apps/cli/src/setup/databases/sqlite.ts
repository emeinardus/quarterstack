// SPDX-License-Identifier: AGPL-3.0-only
import type { DatabaseOption } from "../types";

export const sqlite: DatabaseOption = {
  id: "sqlite",
  label: "SQLite file (single server, no extra service)",
  serverlessCapable: false,
  async collect({ prompt }) {
    const path = await prompt.ask("Path of the database file", "/data/quarterdeck.db");
    return `sqlite://${path.startsWith("/") ? path : `/${path}`}`;
  },
};
