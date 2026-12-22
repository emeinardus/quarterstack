// SPDX-License-Identifier: AGPL-3.0-only
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DeployError, type Files } from "./release";

export function writeFiles(dir: string, files: Files) {
  for (const [path, data] of Object.entries(files)) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
}

export const workFolder = () => mkdtempSync(join(tmpdir(), "qd-"));

/** Runs a command of the person's own repository. It gets the repository's secrets under their names, plus `extra`. */
export function runScript(command: string, secrets: Record<string, string>, extra: Record<string, string>): Promise<void> {
  const { QD_SECRETS: _all, ...env } = { ...process.env, ...secrets, ...extra };
  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true, stdio: "inherit", env });
    child.on("error", (err) => reject(new DeployError(`"${command}" could not be started: ${err.message}`)));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new DeployError(`"${command}" ended with exit code ${code}. Its output is above.`))));
  });
}
