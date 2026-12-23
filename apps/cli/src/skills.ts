// SPDX-License-Identifier: AGPL-3.0-only
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { checkSkill, isArchiveJunk, MAX_SKILL_FILE_BYTES, MAX_SKILL_FILES, skillPathProblem, textOf } from "@quarterstack/core";
import type { Io } from "./commands";
import type { Fetch } from "./setup/types";

export interface Credentials {
  url: string;
  token: string;
}

export interface SkillsDeps {
  fetch: Fetch;
  /** Where `qs login` keeps the address and token. Default: ~/.config/quarterstack/credentials.json */
  credentialsFile: string;
  env: Record<string, string | undefined>;
}

export const defaultCredentialsFile = (env: Record<string, string | undefined>) => env.QS_CREDENTIALS ?? join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "quarterstack", "credentials.json");

/** QS_URL and QS_TOKEN win over the saved file, so a script can use its own token without touching a person's login. */
export function loadCredentials(deps: SkillsDeps): Credentials | null {
  const url = deps.env.QS_URL;
  const token = deps.env.QS_TOKEN;
  if (url && token) return { url: url.replace(/\/+$/, ""), token };
  if (!existsSync(deps.credentialsFile)) return null;
  try {
    const c = JSON.parse(readFileSync(deps.credentialsFile, "utf8")) as Partial<Credentials>;
    return c.url && c.token ? { url: c.url.replace(/\/+$/, ""), token: c.token } : null;
  } catch {
    return null;
  }
}

export const NOT_SIGNED_IN = "Not signed in. Run: qs login --url https://your-quarterstack --token qs_pat_…  (create a token in the web app under More → Access tokens)";

function option(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

/** The API's own words for a failed request, never more than a line. */
async function problem(res: { status: number; text(): Promise<string> }): Promise<string> {
  try {
    const b = JSON.parse(await res.text()) as { detail?: string; title?: string; message?: string };
    return `${res.status}: ${b.detail ?? b.message ?? b.title ?? "request failed"}`.slice(0, 300);
  } catch {
    return `${res.status}: request failed`;
  }
}

export async function call<T>(creds: Credentials, deps: SkillsDeps, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await deps.fetch(`${creds.url}/api/v1${path}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${creds.token}`, ...(init.body !== undefined && { "content-type": "application/json" }) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) throw new Error(await problem(res));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** qs login --url <address> --token <token>: checks the token against the server, then keeps it (file mode 600). */
export async function login(io: Io, args: string[], deps: SkillsDeps): Promise<number> {
  const url = option(args, "--url")?.replace(/\/+$/, "");
  const token = option(args, "--token") ?? deps.env.QS_TOKEN;
  if (!url || !token) {
    io.err("Usage: qs login --url https://your-quarterstack --token qs_pat_…");
    return 1;
  }
  if (!/^https?:\/\//.test(url)) {
    io.err("The address must start with http:// or https://");
    return 1;
  }
  try {
    await call(
      { url, token },
      deps,
      "/skills",
    );
  } catch (e) {
    io.err(`Sign-in failed: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
  mkdirSync(dirname(deps.credentialsFile), { recursive: true, mode: 0o700 });
  writeFileSync(deps.credentialsFile, JSON.stringify({ url, token }, null, 2), { mode: 0o600 });
  chmodSync(deps.credentialsFile, 0o600);
  io.out(`Signed in to ${url}. Credentials saved to ${deps.credentialsFile} (readable by you only).`);
  return 0;
}

export function logout(io: Io, deps: SkillsDeps): number {
  if (existsSync(deps.credentialsFile)) {
    rmSync(deps.credentialsFile);
    io.out("Signed out. The token itself still works until you delete it in the web app.");
  } else io.out("Not signed in.");
  return 0;
}

interface SkillRow {
  id: string;
  name: string;
  description: string;
  version: number;
  fileCount: number;
  totalSize: number;
  updatedAt: string;
}

/** What `qs skills …` does. `args` are the words after "skills". */
export async function skillsCommand(io: Io, args: string[], deps: SkillsDeps): Promise<number> {
  const [sub, ...rest] = args;
  if (sub === "check") return check(io, rest);
  const creds = loadCredentials(deps);
  if (!creds) {
    io.err(NOT_SIGNED_IN);
    return 1;
  }
  try {
    if (sub === "list") return await list(io, creds, deps);
    if (sub === "pull") return await pull(io, rest, creds, deps);
    if (sub === "push") return await push(io, rest, creds, deps);
  } catch (e) {
    io.err(e instanceof Error ? e.message : String(e));
    return 1;
  }
  io.out(SKILLS_HELP);
  return sub && sub !== "help" ? 1 : 0;
}

export const SKILLS_HELP = `qs skills – your skills from the command line

  qs skills list                          List your skills
  qs skills pull <name> --to <folder>     Download a skill into a folder  [--version <n>] [--force]
  qs skills push <folder>                 Upload a folder as a skill; adds a version if it exists  [--no-replace]
  qs skills check <folder>                Check a folder against the skill rules, offline

Sign in once with: qs login --url <address> --token <token>   (or set QS_URL and QS_TOKEN)`;

/** Takes over what is new in the repository. Without it the server's copy still serves, so a failure is only mentioned. */
async function refresh(io: Io, creds: Credentials, deps: SkillsDeps): Promise<void> {
  try {
    await call(creds, deps, "/skills/storage/sync", { method: "POST", body: {} });
  } catch (e) {
    io.err(`Not refreshed from the repository, showing the last known state (${e instanceof Error ? e.message : String(e)})`);
  }
}

async function list(io: Io, creds: Credentials, deps: SkillsDeps): Promise<number> {
  await refresh(io, creds, deps);
  const { items } = await call<{ items: SkillRow[] }>(creds, deps, "/skills");
  if (items.length === 0) io.out("No skills yet.");
  for (const s of items) io.out(`${s.name.padEnd(32)} v${String(s.version).padEnd(4)} ${String(s.fileCount).padStart(3)} file(s)  ${s.description.replace(/\s+/g, " ").slice(0, 70)}`);
  return 0;
}

interface Bundle {
  name: string;
  version: number;
  files: { path: string; size: number; encoding: "utf8" | "base64"; content: string }[];
}

async function pull(io: Io, args: string[], creds: Credentials, deps: SkillsDeps): Promise<number> {
  const name = args[0];
  const to = option(args, "--to");
  if (!name || name.startsWith("--") || !to) {
    io.err("Usage: qs skills pull <name> --to <folder> [--version <n>] [--force]");
    return 1;
  }
  const version = option(args, "--version");
  await refresh(io, creds, deps);
  const { items } = await call<{ items: SkillRow[] }>(creds, deps, "/skills");
  const skill = items.find((s) => s.name === name);
  if (!skill) {
    io.err(`No skill called ${name}. See: qs skills list`);
    return 1;
  }
  const dest = resolve(to);
  if (existsSync(dest) && readdirSync(dest).length > 0 && !args.includes("--force")) {
    io.err(`${dest} is not empty. Use --force to write into it anyway (files with the same name are replaced).`);
    return 1;
  }
  const bundle = await call<Bundle>(creds, deps, `/skills/${skill.id}/bundle${version ? `?version=${encodeURIComponent(version)}` : ""}`);
  // The server's paths are checked again here: a file may never land outside the folder, whatever the server says.
  for (const f of bundle.files) {
    const bad = skillPathProblem(f.path);
    const target = resolve(dest, f.path);
    if (bad || target !== dest && !target.startsWith(dest + sep)) throw new Error(`Refusing to write ${JSON.stringify(f.path)}: ${bad ?? "outside the folder"}`);
  }
  mkdirSync(dest, { recursive: true });
  for (const f of bundle.files) {
    const target = resolve(dest, f.path);
    mkdirSync(dirname(target), { recursive: true });
    if (existsSync(target) && lstatSync(target).isSymbolicLink()) rmSync(target); // never write through a link
    writeFileSync(target, f.encoding === "base64" ? Buffer.from(f.content, "base64") : Buffer.from(f.content, "utf8"), { mode: 0o644 });
  }
  io.out(`Pulled ${bundle.name} (version ${bundle.version}, ${bundle.files.length} file(s)) into ${dest}`);
  return 0;
}

/** Files of a folder as the server wants them. Hidden files, junk and links are left out and counted. */
export function readSkillFolder(folder: string): { files: { path: string; data: Uint8Array }[]; skipped: string[] } {
  const root = resolve(folder);
  const files: { path: string; data: Uint8Array }[] = [];
  const skipped: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(dir, entry.name);
      const rel = relative(root, full).split(sep).join("/");
      if (entry.name.startsWith(".") || isArchiveJunk(rel)) skipped.push(`${rel} (hidden)`);
      else if (entry.isSymbolicLink()) skipped.push(`${rel} (link)`);
      else if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        if (files.length >= MAX_SKILL_FILES + 1) throw new Error(`More than ${MAX_SKILL_FILES} files; a skill may have at most that many.`);
        if (lstatSync(full).size > MAX_SKILL_FILE_BYTES) throw new Error(`${rel} is larger than ${MAX_SKILL_FILE_BYTES / 1_048_576} MiB.`);
        files.push({ path: rel, data: new Uint8Array(readFileSync(full)) });
      } else skipped.push(`${rel} (not a regular file)`);
    }
  };
  walk(root);
  return { files, skipped };
}

function check(io: Io, args: string[]): number {
  const folder = args[0];
  if (!folder) {
    io.err("Usage: qs skills check <folder>");
    return 1;
  }
  if (!existsSync(folder) || !lstatSync(folder).isDirectory()) {
    io.err(`${folder} is not a folder.`);
    return 1;
  }
  const { files, skipped } = readSkillFolder(folder);
  const result = checkSkill(files);
  for (const s of skipped) io.out(`- left out: ${s}`);
  for (const i of result.issues) io.out(`${i.level === "error" ? "✗" : "!"} ${i.path ? `${i.path}: ` : ""}${i.message}`);
  const errors = result.issues.filter((i) => i.level === "error").length;
  io.out(errors === 0 ? `✓ ${result.name}: ${files.length} file(s), valid${result.issues.length ? ` (${result.issues.length} warning(s))` : ""}.` : `${errors} error(s).`);
  return errors === 0 ? 0 : 1;
}

async function push(io: Io, args: string[], creds: Credentials, deps: SkillsDeps): Promise<number> {
  const folder = args[0];
  if (!folder || folder.startsWith("--")) {
    io.err("Usage: qs skills push <folder> [--no-replace]");
    return 1;
  }
  if (!existsSync(folder) || !lstatSync(folder).isDirectory()) {
    io.err(`${folder} is not a folder.`);
    return 1;
  }
  const { files, skipped } = readSkillFolder(folder);
  for (const s of skipped) io.out(`- left out: ${s}`);
  const result = await call<{ created: boolean; changed: boolean; skill: SkillRow; issues: { level: string; message: string; path?: string }[] }>(creds, deps, "/skills/push", {
    method: "POST",
    body: { replace: !args.includes("--no-replace"), files: files.map((f) => { const t = textOf(f.data); return t !== null ? { path: f.path, content: t } : { path: f.path, contentBase64: Buffer.from(f.data).toString("base64") }; }) },
  });
  for (const i of result.issues) io.out(`! ${i.path ? `${i.path}: ` : ""}${i.message}`);
  const s = result.skill;
  io.out(result.created ? `Created ${s.name} (version 1, ${s.fileCount} file(s))` : result.changed ? `Updated ${s.name} to version ${s.version} (${s.fileCount} file(s))` : `${s.name} is unchanged (version ${s.version}).`);
  return 0;
}
