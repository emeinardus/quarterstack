// SPDX-License-Identifier: AGPL-3.0-only
// Writes docs/{de,en}/configuration.md from packages/config/src/docs.ts.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { configSchema, renderConfigDocs } = require("../packages/config/dist/index.js");
const keys = Object.keys(configSchema._def.schema.shape);
for (const lang of ["de", "en"]) {
  writeFileSync(new URL(`../docs/${lang}/configuration.md`, import.meta.url), renderConfigDocs(lang, keys) + "\n");
}
console.log("docs/de/configuration.md and docs/en/configuration.md written");
