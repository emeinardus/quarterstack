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
  /** Asks target-specific questions and returns what the target will do. */
  prepare(ctx: SetupContext): Promise<PreparedTarget>;
}

export interface PreparedTarget {
  /** The API base address the backend will have, if known in advance. */
  apiUrl?: string;
  /** Applies the finished configuration (writes a file, calls a platform API, ...). Returns lines to show. */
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
