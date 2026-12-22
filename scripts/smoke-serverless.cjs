// SPDX-License-Identifier: AGPL-3.0-only
// Boots the built serverless entry the way strict function runtimes load it (no require() of ES modules)
// and asks for /api/v1/meta. Run after `pnpm build`:
//   node --no-experimental-require-module scripts/smoke-serverless.cjs [entry file]
// Set DATABASE_URL (PostgreSQL) and the other required keys to check a configured start, otherwise setup mode is checked.
const { createServer } = require("node:http");
const { join } = require("node:path");

const entry = require(process.argv[2] ?? join(__dirname, "../apps/api/dist/serverless.js"));
const handler = entry.default ?? entry;
const server = createServer(handler);
server.listen(0, "127.0.0.1", async () => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/v1/meta`);
  const body = await res.text();
  console.log(res.status, body);
  process.exit(res.status === 200 ? 0 : 1);
});
