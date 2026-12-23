// SPDX-License-Identifier: AGPL-3.0-only
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guardReport, readClaudeResult, type ReviewJob, type ReviewOutcome, type ReviewRunner, type RunnerStatus } from "@quarterstack/core";
import { claudeArgs } from "./claude-args";
import { spawnProc, type Proc } from "./process";

export class OffRunner implements ReviewRunner {
  readonly kind = "off" as const;
  async status(): Promise<RunnerStatus> {
    return { kind: "off", ready: false, detail: "Reviews are switched off. Set REVIEW_RUNNER to docker (recommended) or local.", version: null };
  }
  async run(): Promise<ReviewOutcome> {
    return { kind: "failed", reason: "The review runner is switched off." };
  }
}

const NEEDS_WORK_DIR = "Quarterstack runs in a container: set REVIEW_WORK_DIR to a directory of the host that is mounted under the same path (see the documentation on reviews).";
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const SAFE_IMAGE = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,255}$/;

/** What a runner needs to know. The token is passed to `claude` only, through its environment. */
export interface RunnerOptions {
  oauthToken: string | null;
}

export interface DockerOptions extends RunnerOptions {
  image: string;
  /** Docker network for the container. Leave empty for the default; use a restricted one to allow only Claude's API. */
  network: string | null;
  /** REVIEW_WORK_DIR: where checkouts and prompts are written. */
  workDir?: string | null;
  /** Quarterstack itself runs in a container: the Docker daemon then looks for mounted directories on its host, not in here. */
  inContainer?: boolean;
  docker?: string;
  memory?: string;
  cpus?: string;
}

function outcomeOf(r: Awaited<ReturnType<Proc>>, timeoutMs: number, token: string): ReviewOutcome {
  if (r.startError) return { kind: "failed", reason: "The runner could not be started. Check that its program is installed." };
  if (r.timedOut) return { kind: "failed", reason: `The review took longer than ${Math.round(timeoutMs / 60000)} minutes and was stopped. Raise REVIEW_TIMEOUT_MIN or review a smaller pull request.` };
  const outcome = readClaudeResult(r.stdout, r.code, r.stderr);
  if (outcome.kind === "ok" && !guardReport(outcome.output, token)) return { kind: "failed", reason: "The report contained the Claude token and was thrown away. Something in the pull request or the skill tries to steal it: look at both, and replace the token." };
  return outcome;
}

/** Writes the system prompt where only this review can read it, outside of the checkout. */
async function withPromptFile<T>(job: ReviewJob, fn: (dir: string, file: string) => Promise<T>, base: string = tmpdir()): Promise<T> {
  const dir = await mkdtemp(join(base, "qs-prompt-"));
  try {
    const file = join(dir, "system.md");
    await writeFile(file, job.systemPrompt, { mode: 0o644 });
    await chmod(dir, 0o755);
    return await fn(dir, file);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Runs the review in a throwaway container: the checkout is mounted read-only, the file system is read-only, no
 * capabilities, no new privileges, limited memory and processes. The container sees the Claude token and nothing else.
 */
export class DockerRunner implements ReviewRunner {
  readonly kind = "docker" as const;
  private readonly docker: string;

  constructor(
    private readonly options: DockerOptions,
    private readonly proc: Proc = spawnProc,
  ) {
    this.docker = options.docker ?? "docker";
  }

  private env(): NodeJS.ProcessEnv {
    return { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: process.env.HOME ?? "/tmp", ...(process.env.DOCKER_HOST ? { DOCKER_HOST: process.env.DOCKER_HOST } : {}) };
  }

  async status(): Promise<RunnerStatus> {
    if (!SAFE_IMAGE.test(this.options.image)) return { kind: "docker", ready: false, detail: "REVIEW_RUNNER_IMAGE is not a valid image name.", version: null };
    if (!this.options.oauthToken) return { kind: "docker", ready: false, detail: "CLAUDE_CODE_OAUTH_TOKEN is not set. Create one with `claude setup-token`.", version: null };
    if (this.options.inContainer && !this.options.workDir) return { kind: "docker", ready: false, detail: NEEDS_WORK_DIR, version: null };
    const v = await this.proc(this.docker, ["version", "--format", "{{.Server.Version}}"], { env: this.env(), timeoutMs: 10_000 });
    if (v.startError || v.code !== 0) return { kind: "docker", ready: false, detail: "Docker is not available to the server (is the docker command installed and the daemon running?).", version: null };
    const img = await this.proc(this.docker, ["image", "inspect", "--format", "{{.Id}}", this.options.image], { env: this.env(), timeoutMs: 10_000 });
    if (img.code !== 0) return { kind: "docker", ready: false, detail: `The image ${this.options.image} does not exist yet. Build it with: docker build -t ${this.options.image} docker/runner`, version: v.stdout.trim() || null };
    return { kind: "docker", ready: true, detail: `Docker, image ${this.options.image}`, version: v.stdout.trim() || null };
  }

  /** The `docker run` arguments, for tests and for reading. The token is named, not given: docker reads it from its own environment. */
  dockerArgs(job: ReviewJob, name: string, promptDir: string, promptFile: string): string[] {
    const inner = claudeArgs(job, "/qs/system.md");
    void promptFile;
    return [
      "run",
      "--rm",
      "--name",
      name,
      ...(this.options.network ? ["--network", this.options.network] : []),
      "--read-only",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--pids-limit",
      "256",
      "--memory",
      this.options.memory ?? "2g",
      "--cpus",
      this.options.cpus ?? "2",
      "--user",
      "1000:1000",
      "--tmpfs",
      "/tmp:rw,size=256m,mode=1777",
      "--tmpfs",
      "/home/runner:rw,size=256m,uid=1000,gid=1000,mode=700",
      "-e",
      "HOME=/home/runner",
      "-e",
      "CLAUDE_CODE_OAUTH_TOKEN",
      "-e",
      "DISABLE_AUTOUPDATER=1",
      "-e",
      "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1",
      "-v",
      `${job.workDir}:/work:ro`,
      "-v",
      `${promptDir}:/qs:ro`,
      "-w",
      "/work",
      this.options.image,
      "claude",
      ...inner,
    ];
  }

  async run(job: ReviewJob): Promise<ReviewOutcome> {
    if (!this.options.oauthToken) return { kind: "failed", reason: "CLAUDE_CODE_OAUTH_TOKEN is not set." };
    if (!SAFE_IMAGE.test(this.options.image)) return { kind: "failed", reason: "REVIEW_RUNNER_IMAGE is not a valid image name." };
    // Docker would mount an empty directory and Claude would review nothing.
    if (this.options.inContainer && !this.options.workDir) return { kind: "failed", reason: NEEDS_WORK_DIR };
    const name = `qs-review-${job.runId.toLowerCase()}`;
    if (!SAFE_NAME.test(name)) return { kind: "failed", reason: "The review could not be started." };
    return withPromptFile(job, async (dir, file) => {
      const r = await this.proc(this.docker, this.dockerArgs(job, name, dir, file), {
        env: { ...this.env(), CLAUDE_CODE_OAUTH_TOKEN: this.options.oauthToken! },
        timeoutMs: job.timeoutMs,
        onTimeout: () => void this.proc(this.docker, ["kill", name], { env: this.env(), timeoutMs: 15_000 }),
      });
      return outcomeOf(r, job.timeoutMs, this.options.oauthToken!);
    }, this.options.workDir ?? undefined);
  }
}

export interface LocalOptions extends RunnerOptions {
  /** The `claude` program. */
  bin: string;
}

/**
 * Runs `claude` as a program of this machine, in the checkout. It gets a clean environment (the Claude token and a
 * temporary home, nothing else) and may only read files
 * of the checkout. That is a rule of Claude Code, not of the system: use the Docker runner for code you do not trust.
 */
export class LocalRunner implements ReviewRunner {
  readonly kind = "local" as const;

  constructor(
    private readonly options: LocalOptions,
    private readonly proc: Proc = spawnProc,
  ) {}

  private env(home: string): NodeJS.ProcessEnv {
    return { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ...(this.options.oauthToken ? { CLAUDE_CODE_OAUTH_TOKEN: this.options.oauthToken } : {}) };
  }

  async status(): Promise<RunnerStatus> {
    if (!this.options.oauthToken) return { kind: "local", ready: false, detail: "CLAUDE_CODE_OAUTH_TOKEN is not set. Create one with `claude setup-token`.", version: null };
    const home = await mkdtemp(join(tmpdir(), "qs-home-"));
    try {
      const v = await this.proc(this.options.bin, ["--version"], { env: this.env(home), timeoutMs: 15_000 });
      if (v.startError || v.code !== 0) return { kind: "local", ready: false, detail: `The program ${this.options.bin} could not be started. Install Claude Code or set REVIEW_CLAUDE_BIN.`, version: null };
      return { kind: "local", ready: true, detail: "Claude Code on this machine (not isolated: use Docker for code you do not trust)", version: v.stdout.trim().split("\n")[0] ?? null };
    } finally {
      await rm(home, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async run(job: ReviewJob): Promise<ReviewOutcome> {
    if (!this.options.oauthToken) return { kind: "failed", reason: "CLAUDE_CODE_OAUTH_TOKEN is not set." };
    const home = await mkdtemp(join(tmpdir(), "qs-home-"));
    try {
      return await withPromptFile(job, async (_dir, file) => {
        const r = await this.proc(this.options.bin, claudeArgs(job, file), { cwd: job.workDir, env: this.env(home), timeoutMs: job.timeoutMs });
        return outcomeOf(r, job.timeoutMs, this.options.oauthToken!);
      });
    } finally {
      await rm(home, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
