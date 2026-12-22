// SPDX-License-Identifier: AGPL-3.0-only

/** How the wizard talks to the person. The terminal implements it; tests script it. */
export interface Prompt {
  out(line: string): void;
  ask(question: string, def?: string): Promise<string>;
  /** Input is not echoed. */
  secret(question: string): Promise<string>;
  choose<T extends string>(question: string, options: { value: T; label: string }[], def?: T): Promise<T>;
  confirm(question: string, def?: boolean): Promise<boolean>;
}

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export interface SetupContext {
  prompt: Prompt;
  fetch: Fetch;
  /** Where a file-based target writes its configuration. */
  envFile: string;
}

/**
 * Where the backend runs. Each target is a plugin; the core of Quarterdeck knows none of them.
 * A target collects what it needs, then applies the finished configuration (writes a file,
 * calls a platform API, ...).
 */
export interface BackendTarget {
  id: string;
  label: string;
  /** true when the platform's file system is not persistent (SQLite impossible, short-lived instances). */
  serverless: boolean;
  /** Whether the target can also serve the web app itself. */
  servesWebApp: boolean;
  /** Whether the process keeps running there, so the built-in scheduler works. Otherwise a cron has to call the instance. */
  keepsRunning: boolean;
  /** Asks target-specific questions and returns what the target will do. */
  prepare(ctx: SetupContext): Promise<PreparedTarget>;
}

export interface PreparedTarget {
  /** The API base address the backend will have, if known in advance. */
  apiUrl?: string;
  /** What is configured there already. The instance's own keys in it are kept: stored tokens are encrypted with them. */
  existing?: Record<string, string>;
  /** What the answers changed about the target, for example because it can go to several places. */
  target?: Partial<Pick<BackendTarget, "serverless" | "servesWebApp" | "keepsRunning">>;
  /** One address for web app and backend was chosen already. */
  oneAddress?: boolean;
  /** Where files of the instance live there; the default for a SQLite file. */
  dataFolder?: string;
  /** The target also puts the web app online, so it needs an https address without a path. */
  hostsWebApp?: boolean;
  /** The target calls the digest and usage jobs itself; no cron service is needed. */
  callsJobs?: boolean;
  /** An address for the API next to the web app, offered as the default. */
  suggestApiUrl?(webUrl: string): string;
  /** Keys that are set there in a way the wizard must not repeat, for example through X_FILE. */
  setElsewhere?: string[];
  /**
   * Applies the finished configuration (writes a file, calls a platform API, ...). Returns lines to show.
   * Takes keys out of `values` that the target already has and that must stay as they are.
   */
  apply(values: Record<string, string>, ctx: SetupContext): Promise<string[]>;
}

/** Where the data lives. Returns a DATABASE_URL; providers may create the database first. */
export interface DatabaseOption {
  id: string;
  label: string;
  /** false for options that need a persistent local disk. */
  serverlessCapable: boolean;
  collect(ctx: SetupContext, target: BackendTarget): Promise<string>;
}

export class SetupAbort extends Error {}

export async function readJson(res: Awaited<ReturnType<Fetch>>, what: string): Promise<any> {
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: { message?: string }; message?: string };
      detail = body.error?.message ?? body.message ?? "";
    } catch {
      /* body is not JSON */
    }
    throw new SetupAbort(`${what} failed (HTTP ${res.status})${detail ? `: ${detail}` : ""}`);
  }
  return res.json();
}
