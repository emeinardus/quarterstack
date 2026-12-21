#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
import { configCheck, configInit, dbMigrate, setupInteractive, type Io } from "./commands";

const HELP = `qd – Quarterdeck command line

Usage:
  qd setup                    Set up this instance in the terminal (same steps as the browser wizard)
  qd config init              Create quarterdeck.env with generated secrets
  qd config check [--connect] Validate the configuration, optionally test connections
  qd db migrate               Apply database migrations
  qd --version

The configuration file is QD_ENV_FILE or ./quarterdeck.env.`;

const io: Io = { out: (l) => console.log(l), err: (l) => console.error(l) };

async function run(argv: string[]): Promise<number> {
  const [cmd, sub, ...rest] = argv;
  const envFile = process.env.QD_ENV_FILE ?? "quarterdeck.env";
  if (cmd === "--version" || cmd === "-v") return io.out("0.1.0"), 0;
  if (cmd === "setup") return setupInteractive(envFile, io);
  if (cmd === "config" && sub === "init") return configInit(envFile, io);
  if (cmd === "config" && sub === "check") return configCheck(io, rest.includes("--connect"));
  if (cmd === "db" && sub === "migrate") return dbMigrate(io);
  io.out(HELP);
  return cmd && cmd !== "help" && cmd !== "--help" ? 1 : 0;
}

run(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  },
);
