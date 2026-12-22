// SPDX-License-Identifier: AGPL-3.0-only
import type { Interview } from "./interview";

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

/** What the instance runs on decides which databases fit. */
export interface DatabaseContext {
  iv: Interview;
  fetch: Fetch;
  /** Folder for a database file; null where no disk survives a restart. */
  dataFolder: string | null;
  /** That folder is fixed (inside a container), so nobody has to be asked. */
  fixedFolder: boolean;
  /** Many short-lived instances open connections of their own. */
  serverless: boolean;
  /** Tries the connection from this machine. Returns what is wrong, or null. */
  tryDatabase(url: string): Promise<string | null>;
}

export interface DatabaseAnswer {
  /** For the summary, without secrets. */
  summary: string;
  /** Creates the database if it has to be created, and returns its DATABASE_URL. Called after the person has agreed. */
  url(): Promise<string>;
  /** Of a database that exists already and could be reached. */
  link?: string;
  /** It holds the data of an instance that is to go on. */
  existing?: boolean;
  /** The encryption key of that instance. */
  formerKey?: string;
}

/** Where the data lives. A new one is a file in databases/ and an entry in registry.ts. */
export interface DatabaseOption {
  id: string;
  label(): string;
  hint(): string;
  /** Lives in a file, so it needs a disk that stays. */
  needsDisk: boolean;
  ask(ctx: DatabaseContext): Promise<DatabaseAnswer>;
}

/** Stops the wizard, or the step it is in, with a message for the person. */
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
    throw new SetupAbort(`${what}: HTTP ${res.status}${detail ? `, ${detail}` : ""}`);
  }
  return res.json();
}
