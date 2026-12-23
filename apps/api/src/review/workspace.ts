// SPDX-License-Identifier: AGPL-3.0-only
import { execFile } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, normalize, sep } from "node:path";
import { ReviewFailure, type ReviewWorkspace, type ReviewWorkspaces, type WorkspaceRequest } from "@quarterstack/core";
import { GITHUB_COM, type GitHubUrls } from "../github/urls";

const GIT_TIMEOUT_MS = 5 * 60_000;
const MAX_TREE_BYTES = 1_500_000_000;
const MAX_ENTRIES = 300_000;

/** Names that make Claude Code load settings, hooks, MCP servers or instructions from a directory it works in. */
const LOADED_BY_CLAUDE = [/^\.claude/i, /^\.mcp(\.json)?$/i, /^claude(\.local)?\.md$/i, /^\.quarterstack$/i];

export const isLoadedByClaude = (name: string) => LOADED_BY_CLAUDE.some((re) => re.test(name));

export interface SanitizeResult {
  files: number;
  removed: string[];
}

/**
 * Makes a checkout safe to hand to Claude Code: removes `.git`, everything Claude Code would load from the tree
 * (settings, hooks, MCP servers, CLAUDE.md files, at any depth), and every symbolic link or special file, so nothing
 * can point outside of the directory. Never follows a link.
 */
export async function sanitizeTree(root: string): Promise<SanitizeResult> {
  const removed: string[] = [];
  let files = 0;
  let bytes = 0;
  let entries = 0;
  const drop = async (path: string, rel: string) => {
    await rm(path, { recursive: true, force: true });
    removed.push(rel);
  };
  const walk = async (dir: string, rel: string): Promise<void> => {
    for (const name of await readdir(dir)) {
      if (++entries > MAX_ENTRIES) throw new ReviewFailure("The repository has too many files to review.");
      const path = join(dir, name);
      const r = rel ? `${rel}/${name}` : name;
      if (name === ".git" || isLoadedByClaude(name)) {
        await drop(path, r);
        continue;
      }
      const st = await lstat(path);
      if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) {
        await drop(path, r);
        continue;
      }
      if (st.isDirectory()) {
        await chmod(path, 0o755).catch(() => undefined);
        await walk(path, r);
      } else {
        files++;
        bytes += st.size;
        if (bytes > MAX_TREE_BYTES) throw new ReviewFailure("The repository is too large to review.");
        await chmod(path, 0o644).catch(() => undefined);
      }
    }
  };
  await walk(root, "");
  return { files, removed };
}

type Exec = (file: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; timeout: number; maxBuffer: number }) => Promise<void>;

const run: Exec = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(file, args, options, (err) => (err ? reject(err) : resolve()));
  });

/** Files that go next to the checkout; a path may not leave `.quarterstack/skill`. */
export function skillTarget(root: string, path: string): string | null {
  const clean = normalize(path).replace(/^([/\\])+/, "");
  if (clean === "" || clean === "." || clean.startsWith("..") || clean.includes(`..${sep}`) || clean.includes("\0")) return null;
  return join(root, ".quarterstack", "skill", clean);
}

/**
 * Checks the code of a pull request out into a temporary directory (shallow, at the exact commit), cleans it, and adds the
 * diff and details for the review. The GitHub token reaches git through its environment, never through the command line,
 * a URL or a file, and is not available to the review.
 */
export class GitReviewWorkspaces implements ReviewWorkspaces {
  constructor(
    private readonly urls: GitHubUrls = GITHUB_COM,
    private readonly baseDir: string = join(tmpdir(), "quarterstack-review"),
    private readonly git: string = "git",
    private readonly exec: Exec = run,
  ) {}

  async create(req: WorkspaceRequest): Promise<ReviewWorkspace> {
    if (!/^[0-9a-f]{40}$|^[0-9a-f]{64}$/i.test(req.sha)) throw new ReviewFailure("The commit to review is not valid.");
    if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(req.fullName)) throw new ReviewFailure("The repository name is not valid.");
    await mkdir(this.baseDir, { recursive: true, mode: 0o755 });
    const dir = await mkdtemp(join(this.baseDir, "run-"));
    const dispose = () => rm(dir, { recursive: true, force: true });
    try {
      await chmod(dir, 0o755);
      const header = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${req.token}`).toString("base64")}`;
      const env: NodeJS.ProcessEnv = {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: dir,
        GIT_TERMINAL_PROMPT: "0",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_LFS_SKIP_SMUDGE: "1",
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: `http.${this.urls.web.replace(/\/+$/, "")}/.extraheader`,
        GIT_CONFIG_VALUE_0: header,
      };
      const opts = { cwd: dir, env, timeout: GIT_TIMEOUT_MS, maxBuffer: 1_000_000 };
      const safe = ["-c", "core.hooksPath=/dev/null", "-c", "protocol.file.allow=never", "-c", "protocol.ext.allow=never", "-c", "submodule.recurse=false", "-c", "core.fsmonitor=false"];
      try {
        await this.exec(this.git, [...safe, "init", "--quiet"], opts);
        await this.exec(this.git, [...safe, "remote", "add", "origin", `${this.urls.web.replace(/\/+$/, "")}/${req.fullName}.git`], opts);
        await this.exec(this.git, [...safe, "fetch", "--quiet", "--depth", "1", "--no-tags", "--no-recurse-submodules", "origin", req.sha], opts);
        await this.exec(this.git, [...safe, "checkout", "--quiet", "--detach", "FETCH_HEAD"], opts);
      } catch {
        // The message of git can quote the URL or the header: say only what went wrong.
        throw new ReviewFailure("The code of the pull request could not be fetched from GitHub (does the connection have read access to the repository?).");
      }
      await sanitizeTree(dir);
      const q = join(dir, ".quarterstack");
      await mkdir(q, { recursive: true });
      await writeFile(join(q, "pr.diff"), req.diff);
      await writeFile(join(q, "pr.json"), JSON.stringify(req.meta, null, 2));
      for (const f of req.skillFiles) {
        const target = skillTarget(dir, f.path);
        if (!target) continue;
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, f.content);
      }
      await sanitizeTreeKeeping(dir);
      return { dir, dispose };
    } catch (err) {
      await dispose();
      throw err;
    }
  }
}

/** Makes the files that were added after cleaning readable for the runner's user, without touching anything else. */
async function sanitizeTreeKeeping(dir: string) {
  const q = join(dir, ".quarterstack");
  const walk = async (d: string) => {
    await chmod(d, 0o755).catch(() => undefined);
    for (const name of await readdir(d)) {
      const p = join(d, name);
      const st = await lstat(p);
      if (st.isDirectory()) await walk(p);
      else if (st.isFile()) await chmod(p, 0o644).catch(() => undefined);
    }
  };
  await walk(q);
}
