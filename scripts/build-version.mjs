// SPDX-License-Identifier: AGPL-3.0-only
// The version of a build: QS_RELEASE_VERSION=v1.4.0 for a tag, otherwise <source version>-edge.<commit>.
// Run directly it prints version=... for GITHUB_OUTPUT. Needs no installed packages.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const source = /SOURCE_VERSION = "([^"]+)"/.exec(readFileSync(join(root, "packages/config/src/version.ts"), "utf8"))[1];
const wanted = process.env.QS_RELEASE_VERSION?.replace(/^v/, "");
if (wanted && wanted !== source && !wanted.startsWith(`${source}-`)) {
  console.error(`The tag says ${wanted}, packages/config/src/version.ts says ${source}. Change one of them.`);
  process.exit(1);
}
export const commit = process.env.GITHUB_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
export const version = wanted || `${source}-edge.${commit.slice(0, 7)}`;

if (process.argv[1] === import.meta.filename) console.log(`version=${version}`);
