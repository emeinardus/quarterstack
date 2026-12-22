// SPDX-License-Identifier: AGPL-3.0-only
import type { z } from "zod";
import type { Prompt } from "../setup/types";
import { DeployError, type Files, type Http, type ReleaseInfo } from "./release";

/**
 * Where a part of an instance can run. Every place is one file that exports one object and is listed in
 * backends/index.ts or frontends/index.ts. Commands, quarterdeck.yaml and the wizard work with whatever is listed;
 * none of them knows a provider.
 */
interface Place<S extends z.ZodRawShape> {
  /** The value of `type` in quarterdeck.yaml. */
  type: string;
  /** One line for the wizard's list. */
  label: string;
  /** What does not work there. Shown before anybody chooses it. */
  limits?: string;
  /** Its own fields in quarterdeck.yaml; `type` and `url` are always there. */
  fields: S;
  /** Asks for the fields and the secrets it needs. Without it, the wizard does not offer the place. */
  ask?(ctx: AskContext): Promise<Answers<S>>;
}

export interface AskContext {
  prompt: Prompt;
  /** Reads the key of an SSH server and checks a login. Replaced in tests. */
  ssh: SshTools;
}

export interface SshTools {
  readHostKey(host: string, port: number): Promise<string>;
  /** Runs a command and returns its output; throws a DeployError when it fails. */
  run(login: SshLogin, command: string): Promise<string>;
  openWebspace(spec: Record<string, unknown>, secrets: Record<string, string>): Promise<{ list(): Promise<string[]>; close(): Promise<void> }>;
}

export interface SshLogin {
  host: string;
  port: number;
  user: string;
  hostKey?: string;
  password?: string;
  privateKey?: string;
}

export interface Answers<S extends z.ZodRawShape = z.ZodRawShape> {
  fields: Partial<z.input<z.ZodObject<S>>>;
  /** Repository secrets by name. */
  secrets: Record<string, string>;
  /** Files the repository needs in addition, for example a script to fill in. */
  files?: Record<string, string>;
}

interface RunContext<S extends z.ZodRawShape> {
  spec: z.output<z.ZodObject<S>> & { url: string };
  release: ReleaseInfo;
  secrets: Record<string, string>;
  http: Http;
  out(line: string): void;
  wait(ms: number): Promise<void>;
}

export interface BackendContext<S extends z.ZodRawShape> extends RunContext<S> {
  /** The complete configuration, secrets included. */
  env: Record<string, string>;
  /** The container image of this version. */
  image: string;
  /** Unpacks the bundle for function platforms. */
  functionBundle(): Promise<Files>;
  /** The web app, when it is to be served together with the backend. */
  site: Files | null;
  /** Has to be called before anything changes, with the keys the place has already. Throws when something is missing. */
  check(present: Set<string>): void;
}

export interface DnsRecord {
  type: string;
  name: string;
  value: string;
}

export interface BackendResult {
  /** Another address that reaches the new backend, for as long as the DNS records do not exist. */
  fallback?: string;
  /** The place itself has seen the new version answer. */
  seen?: boolean;
  dns?: DnsRecord[];
  notes?: string[];
}

export interface Backend<S extends z.ZodRawShape = any> extends Place<S> {
  /** Whether the process stays up, so digest and usage run on their own. Otherwise the repository calls them. */
  keepsRunning(spec: z.output<z.ZodObject<S>>): boolean;
  /** Has a disk of its own, so SQLite is possible. */
  hasDisk?: boolean;
  /** Can show the web app under its own address (`frontend.type: backend`). */
  servesWebApp?: boolean;
  /** Settings that fit the place unless quarterdeck.yaml says otherwise. */
  defaults?: Record<string, string>;
  /** Missing for a place that somebody else takes care of. */
  deploy?(ctx: BackendContext<S>): Promise<BackendResult>;
}

export interface Frontend<S extends z.ZodRawShape = any> extends Place<S> {
  /** Which rules for headers and unknown addresses the files bring along. */
  kind: "webspace" | "github-pages" | "folder";
  /** The site is online when `deploy` is done, so it can be checked. */
  live: boolean;
  deploy?(site: Files, ctx: RunContext<S>): Promise<void>;
}

export const backend = <S extends z.ZodRawShape>(b: Backend<S>) => b;
export const frontend = <S extends z.ZodRawShape>(f: Frontend<S>) => f;

export function need(secrets: Record<string, string>, name: string, what: string): string {
  const value = secrets[name];
  if (!value) throw new DeployError(`The secret ${name} is missing (${what}).`);
  return value;
}
