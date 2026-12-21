// SPDX-License-Identifier: AGPL-3.0-only
import { spawn } from "node:child_process";

export interface ProcResult {
  stdout: string;
  stderr: string;
  code: number | null;
  timedOut: boolean;
  /** The program could not be started (not installed, no permission). */
  startError: string | null;
}

export interface ProcOptions {
  cwd?: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** Called when the time is up, before the process is stopped (e.g. to stop a container). */
  onTimeout?: () => void;
  maxOutput?: number;
}

export type Proc = (file: string, args: string[], options: ProcOptions) => Promise<ProcResult>;

const MAX_OUTPUT = 8_000_000;

/** Runs a program with a clean environment and a time limit. Output is capped; nothing goes through a shell. */
export const spawnProc: Proc = (file, args, options) =>
  new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const cap = options.maxOutput ?? MAX_OUTPUT;
    const finish = (r: Partial<ProcResult>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, code: null, timedOut, startError: null, ...r });
    };
    let child;
    try {
      child = spawn(file, args, { cwd: options.cwd, env: options.env, stdio: ["ignore", "pipe", "pipe"], shell: false, detached: true });
    } catch (err) {
      resolve({ stdout, stderr, code: null, timedOut: false, startError: (err as Error).message });
      return;
    }
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        options.onTimeout?.();
      } catch {
        /* ignore */
      }
      // The whole process group: a program may have started others that would keep the output open.
      const stop = (signal: NodeJS.Signals) => {
        try {
          if (child.pid) process.kill(-child.pid, signal);
        } catch {
          child.kill(signal);
        }
      };
      stop("SIGTERM");
      setTimeout(() => stop("SIGKILL"), 5000).unref?.();
    }, options.timeoutMs);
    timer.unref?.();
    child.stdout.on("data", (d: Buffer) => {
      if (stdout.length < cap) stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 100_000) stderr += d.toString("utf8");
    });
    child.on("error", (err) => finish({ startError: err.message }));
    child.on("close", (code) => finish({ code }));
  });
