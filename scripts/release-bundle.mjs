// SPDX-License-Identifier: AGPL-3.0-only
// Builds the files of a release into dist/release. Run after `pnpm build` (or use `pnpm bundle:release`).
//   QD_RELEASE_VERSION=1.4.0 for a tag; without it the version is <source version>-edge.<commit>.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { build } from "esbuild";
import { zipSync } from "fflate";

const require = createRequire(import.meta.url);
const root = join(import.meta.dirname, "..");
const out = join(root, "dist/release");
const { SOURCE_VERSION } = require(join(root, "packages/config/dist/index.js"));

const wanted = process.env.QD_RELEASE_VERSION?.replace(/^v/, "");
if (wanted && wanted !== SOURCE_VERSION && !wanted.startsWith(`${SOURCE_VERSION}-`)) {
  console.error(`The tag says ${wanted}, packages/config/src/version.ts says ${SOURCE_VERSION}. Change one of them.`);
  process.exit(1);
}
const commit = process.env.GITHUB_SHA ?? execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
const version = wanted || `${SOURCE_VERSION}-edge.${commit.slice(0, 7)}`;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const files = {};
const write = (name, data) => {
  writeFileSync(join(out, name), data);
  files[name] = createHash("sha256").update(data).digest("hex");
};
const zip = (entries) => zipSync(Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, [typeof v === "string" ? Buffer.from(v) : v, { mtime: "2020-01-01T00:00:00Z" }]])), { level: 9 });
const tree = (dir) => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [relative(dir, join(e.parentPath, e.name)).replaceAll("\\", "/"), readFileSync(join(e.parentPath, e.name))]));

const bundle = async (entry, external) => {
  const r = await build({
    entryPoints: [join(root, entry)],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    keepNames: true,
    legalComments: "eof",
    logLevel: "warning",
    logOverride: { "require-resolve-not-external": "silent" },
    define: { __QD_VERSION__: JSON.stringify(version) },
    external: ["better-sqlite3", "pg-native", ...external],
    write: false,
  });
  return r.outputFiles[0].contents;
};

// The command line, which also is the setup wizard and the deployment program. ssh2 works without its optional native parts.
write("qd.cjs", await bundle("apps/cli/dist/main.js", ["cpu-features", "*.node"]));

// The web app. Its address of the API is written into config.json when it is deployed.
write("quarterdeck-web.zip", zip(tree(join(root, "apps/web/dist"))));

// The backend for platforms that run Node functions. Only the password hashing is native and comes from npm.
const api = JSON.parse(readFileSync(join(root, "apps/api/package.json"), "utf8"));
const argon2 = require(require.resolve("@node-rs/argon2/package.json", { paths: [join(root, "apps/api")] })).version;
const optional = ["@nestjs/microservices", "@nestjs/websockets", "class-validator", "class-transformer"]; // Nest asks for them only when they are used
write(
  "quarterdeck-serverless.zip",
  zip({
    ...tree(join(root, "deploy/serverless")),
    "lib/quarterdeck.js": await bundle("apps/api/dist/serverless.js", ["@node-rs/argon2", ...optional.flatMap((n) => [n, `${n}/*`])]),
    "package.json": `${JSON.stringify({ name: "quarterdeck-serverless", version, private: true, license: "AGPL-3.0-only", engines: api.engines, dependencies: { "@node-rs/argon2": argon2 } }, null, 2)}\n`,
    LICENSE: readFileSync(join(root, "LICENSE")),
  }),
);
write("release.json", `${JSON.stringify({ version, commit }, null, 2)}\n`);
writeFileSync(join(out, "SHA256SUMS"), Object.entries(files).map(([n, h]) => `${h}  ${n}\n`).join(""));
console.log(`${version}: ${[...Object.keys(files), "SHA256SUMS"].join(", ")} in dist/release`);
