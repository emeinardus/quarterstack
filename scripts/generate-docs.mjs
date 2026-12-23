// SPDX-License-Identifier: AGPL-3.0-only
// Writes contract/configuration.{en,de}.md from packages/config/src/docs.ts.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { configSchema, renderConfigDocs } = require("../packages/config/dist/index.js");
const keys = Object.keys(configSchema._def.schema.shape);
for (const lang of ["de", "en"]) {
  writeFileSync(new URL(`../contract/configuration.${lang}.md`, import.meta.url), renderConfigDocs(lang, keys) + "\n");
}
console.log("contract/configuration.en.md and configuration.de.md written");
