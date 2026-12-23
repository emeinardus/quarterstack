// SPDX-License-Identifier: AGPL-3.0-only
import { join } from "node:path";
import { t } from "../i18n";
import type { DatabaseOption } from "../types";

export const sqlite: DatabaseOption = {
  id: "sqlite",
  label: () => t("In a file on the server (SQLite)", "In einer Datei auf dem Server (SQLite)"),
  hint: () => t("Nothing to set up. Good for one instance with a few people.", "Nichts einzurichten. Gut für eine Instanz mit wenigen Leuten."),
  needsDisk: true,
  async ask({ iv, dataFolder, fixedFolder }) {
    const usual = fixedFolder ? `${dataFolder}/quarterstack.db` : join(dataFolder!, "quarterstack.db");
    const path = fixedFolder ? usual : await iv.ask({ id: "db.file", q: t("Path of the database file", "Pfad der Datenbankdatei"), def: usual });
    return { summary: `SQLite, ${path}`, url: async () => `sqlite://${path.startsWith("/") ? path : `/${path}`}` };
  },
};
