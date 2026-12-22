// SPDX-License-Identifier: AGPL-3.0-only
// Prints the section of CHANGELOG.md for one version: node scripts/release-notes.mjs v1.4.0
import { readFileSync } from "node:fs";
import { join } from "node:path";

const version = process.argv[2]?.replace(/^v/, "");
const text = readFileSync(join(import.meta.dirname, "../CHANGELOG.md"), "utf8");
const section = text.split(/^## (?=\[)/m).find((s) => s.startsWith(`[${version}]`));
if (!section) {
  console.error(`CHANGELOG.md has no section for ${version}.`);
  process.exit(1);
}
console.log(section.slice(section.indexOf("\n")).trim());
