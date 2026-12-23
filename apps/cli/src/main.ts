#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
import { VERSION } from "@quarterdeck/config";
import { conformanceCommand } from "./conformance/command";
import { demoCommand } from "./demo";
import { defaultCredentialsFile, login, logout, skillsCommand, type SkillsDeps } from "./skills";
import { deployCommand, jobsCommand, type DeployDeps } from "./deploy/command";
import { updateCommand } from "./deploy/update";
import type { Fetch } from "./setup/types";
import { configCheck, configInit, dbExport, dbImport, dbMigrate, keysRotate, setupFromEnvironment, setupInteractive, userFirstCode, userResetLink, vapid, type Io } from "./commands";

const HELP = `qd – Quarterdeck command line

Usage:
  qd setup                    Set up an instance: where it runs, its address, database, sign-in
  qd setup --lang en|de       The same without asking for the language first
  qd setup --dir <folder>     Where the wizard keeps its files (default: Quarterdeck on the desktop)
  qd setup --non-interactive  The same without questions, with values from environment variables
  qd deploy [--web-only|--backend-only]  Bring web app and backend to what quarterdeck.yaml says
  qd update [--pull-request]  Move quarterdeck.yaml to the newest version
  qd jobs                     Call digest and usage once, for backends that do not keep running
  qd config init              Create quarterdeck.env with generated secrets
  qd config check [--connect] Validate the configuration, optionally test connections
  qd db migrate               Apply database migrations
  qd db export [--out <file>] Write all data to a file (backup, move to another database)
  qd db import <file>         Load such a file into an empty database
  qd user reset-link <email>  One-time link to set a new password (recovery without mail)
  qd user first-code          The setup code the first account needs
  qd keys rotate              Re-encrypt stored tokens after changing ENCRYPTION_KEY
  qd conformance <url> --email <e> [--password-env <NAME>]  Check a backend against the API contract
  qd vapid                    Print a new key pair for web push
  qd login --url <a> --token <t>  Sign in to a Quarterdeck with a personal access token
  qd logout                   Forget the saved token
  qd skills <list|pull|push|check>  Work with your skills (qd skills help)
  qd demo <load|remove>           Add or remove a few example projects, tasks and notes
  qd --version

The configuration file is QD_ENV_FILE or ./quarterdeck.env.`;

const io: Io = { out: (l) => console.log(l), err: (l) => console.error(l) };

async function run(argv: string[]): Promise<number> {
  const [cmd, sub, ...rest] = argv;
  const envFile = process.env.QD_ENV_FILE ?? "quarterdeck.env";
  if (cmd === "--version" || cmd === "-v") return io.out(VERSION), 0;
  if (cmd === "setup") {
    const options = argv.slice(1);
    const value = (name: string) => (options.includes(name) ? options.splice(options.indexOf(name), 2)[1] : undefined);
    const lang = value("--lang");
    const source = value("--source");
    const folder = value("--dir");
    if (options.length === 0 && (!lang || lang === "en" || lang === "de") && (!source || /^[\w.-]+\/[\w.-]+$/.test(source))) return setupInteractive(envFile, io, { source, folder, lang: lang as "en" | "de" | undefined });
    if (options.length === 1 && options[0] === "--non-interactive") return setupFromEnvironment(envFile, io);
    return io.err("Usage: qd setup [--lang en|de] [--source owner/name] [--dir folder] | qd setup --non-interactive"), 1;
  }
  if (cmd === "config" && sub === "init") return configInit(envFile, io);
  if (cmd === "config" && sub === "check") return configCheck(io, rest.includes("--connect"));
  if (cmd === "db" && sub === "migrate") return dbMigrate(io);
  if (cmd === "db" && sub === "export") {
    const i = rest.indexOf("--out");
    const stamp = new Date().toISOString().slice(0, 10);
    return dbExport(io, i >= 0 && rest[i + 1] ? rest[i + 1]! : `quarterdeck-export-${stamp}.ndjson`, VERSION);
  }
  if (cmd === "db" && sub === "import") return rest[0] ? dbImport(io, rest[0]) : (io.err("Usage: qd db import <file>"), 1);
  if (cmd === "conformance") return conformanceCommand(io, [sub, ...rest].filter((x): x is string => x !== undefined), process.env);
  if (cmd === "vapid") return vapid(io);
  if (cmd === "keys" && sub === "rotate") return keysRotate(io);
  if (cmd === "user" && sub === "reset-link") return rest[0] ? userResetLink(io, rest[0]) : (io.err("Usage: qd user reset-link <email>"), 1);
  if (cmd === "user" && sub === "first-code") return userFirstCode(io);
  if (cmd === "deploy" || cmd === "update" || cmd === "jobs") {
    const deps: DeployDeps = { http: globalThis.fetch, env: process.env };
    return { deploy: () => deployCommand(io, argv.slice(1), deps), update: () => updateCommand(io, argv.slice(1), deps), jobs: () => jobsCommand(io, deps) }[cmd]();
  }
  const deps: SkillsDeps = { fetch: globalThis.fetch as unknown as Fetch, env: process.env, credentialsFile: defaultCredentialsFile(process.env) };
  if (cmd === "login") return login(io, [sub, ...rest].filter((x): x is string => x !== undefined), deps);
  if (cmd === "logout") return logout(io, deps);
  if (cmd === "demo") return demoCommand(io, [sub, ...rest].filter((x): x is string => x !== undefined), deps);
  if (cmd === "skills") return skillsCommand(io, [sub, ...rest].filter((x): x is string => x !== undefined), deps);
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
