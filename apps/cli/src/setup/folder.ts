// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

/** The desktop, wherever this system has it: Windows lets people and OneDrive move it. Null without one, on a server for example. */
export function desktop(platform = process.platform, home = homedir()): string | null {
  if (platform === "win32") {
    try {
      const path = execFileSync("powershell.exe", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetFolderPath('Desktop')"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim();
      if (path && existsSync(path)) return path;
    } catch {
      /* no PowerShell: the usual place */
    }
  } else if (platform === "linux") {
    try {
      const path = execFileSync("xdg-user-dir", ["DESKTOP"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
      if (path && path !== home && existsSync(path)) return path;
    } catch {
      /* not a desktop system */
    }
  }
  const usual = join(home, "Desktop");
  return existsSync(usual) ? usual : null;
}

/** One folder for everything the wizard writes: on the desktop, or in the home folder where there is none. */
export const usualFolder = () => join(desktop() ?? homedir(), "Quarterstack");

/** Puts the wizard itself into the folder, with a file to start it by double click. Only for the single file qs.cjs. */
export function keepWizard(folder: string, script = process.argv[1] ?? "", platform = process.platform): string | null {
  if (basename(script) !== "qs.cjs" || !existsSync(script)) return null;
  mkdirSync(folder, { recursive: true });
  const target = join(folder, "qs.cjs");
  if (!existsSync(target) || realpathSync(target) !== realpathSync(script)) copyFileSync(script, target);
  const [name, text] =
    platform === "win32"
      ? ["Quarterstack Setup.cmd", '@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\nnode qs.cjs setup\r\npause\r\n']
      : [platform === "darwin" ? "Quarterstack Setup.command" : "quarterstack-setup.sh", '#!/bin/sh\ncd "$(dirname "$0")" && exec node qs.cjs setup\n'];
  const starter = join(folder, name!);
  writeFileSync(starter, text!);
  if (platform !== "win32") chmodSync(starter, 0o755);
  return starter;
}
