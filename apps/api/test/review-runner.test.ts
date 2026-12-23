import { mkdtempSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { chmod, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readClaudeResult, REVIEW_REPORT_SCHEMA, safeText, type ReviewJob } from "@quarterstack/core";
import { claudeArgs } from "../src/review/claude-args";
import { DockerRunner, LocalRunner, OffRunner } from "../src/review/runners";
import type { Proc, ProcResult } from "../src/review/process";
import { reviewRunnerFor } from "../src/review/setup";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";

const made: string[] = [];
afterEach(async () => {
  for (const d of made.splice(0)) await rm(d, { recursive: true, force: true });
});

const job = (over: Partial<ReviewJob> = {}): ReviewJob => ({ runId: "01HABCDEF", workDir: "/tmp/checkout", systemPrompt: "SYSTEM PROMPT", prompt: "Review it", schema: REVIEW_REPORT_SCHEMA, model: null, maxTurns: 12, timeoutMs: 5000, ...over });
const TOKEN = "sk-ant-oat01-secret-token-value";
const result = (over: Partial<ProcResult> = {}): ProcResult => ({ stdout: "", stderr: "", code: 0, timedOut: false, startError: null, ...over });
const okJson = (structured: unknown) => JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "done", structured_output: structured, total_cost_usd: 0.1 });

describe("readClaudeResult", () => {
  it("takes the structured output", () => {
    expect(readClaudeResult(okJson({ summary: "s", findings: [] }), 0)).toEqual({ kind: "ok", output: { summary: "s", findings: [] } });
  });
  it("finds the JSON line among noise", () => {
    expect(readClaudeResult(`warning\n${okJson({ a: 1 })}\n`, 0)).toEqual({ kind: "ok", output: { a: 1 } });
  });
  it("recognises a reached usage limit, also with exit code 0, and its reset time", () => {
    const body = JSON.stringify({ is_error: true, subtype: "success", result: "Claude AI usage limit reached|1900000000" });
    expect(readClaudeResult(body, 0)).toEqual({ kind: "rate_limited", resetAt: new Date(1_900_000_000_000) });
    expect(readClaudeResult(JSON.stringify({ is_error: true, result: "You've hit your limit · resets 3pm" }), 0)).toEqual({ kind: "rate_limited", resetAt: null });
    expect(readClaudeResult("", 1, "Error: 429 Too Many Requests")).toEqual({ kind: "rate_limited", resetAt: null });
  });
  it("explains a rejected token without echoing anything secret", () => {
    const r = readClaudeResult(JSON.stringify({ is_error: true, result: `Invalid API key · Please run /login ${TOKEN}` }), 1);
    expect(r.kind).toBe("failed");
    expect(JSON.stringify(r)).not.toContain(TOKEN);
    expect(JSON.stringify(r)).toContain("CLAUDE_CODE_OAUTH_TOKEN");
  });
  it("fails clearly on other errors, missing output, junk and max turns", () => {
    expect(readClaudeResult(JSON.stringify({ is_error: true, result: `boom ${TOKEN}` }), 0)).toMatchObject({ kind: "failed" });
    expect(JSON.stringify(readClaudeResult(JSON.stringify({ is_error: true, result: `boom ${TOKEN}` }), 0))).not.toContain(TOKEN);
    expect(readClaudeResult(JSON.stringify({ is_error: false, subtype: "success", result: "text only" }), 0)).toMatchObject({ kind: "failed", reason: "Claude did not return a structured report." });
    expect(readClaudeResult("not json at all", 0)).toMatchObject({ kind: "failed" });
    expect(readClaudeResult("", 2, "crash")).toMatchObject({ kind: "failed", reason: expect.stringContaining("code 2") });
    expect(readClaudeResult(JSON.stringify({ is_error: false, subtype: "error_max_turns" }), 0)).toMatchObject({ kind: "failed", reason: expect.stringContaining("REVIEW_MAX_TURNS") });
  });
  it("hides token-like strings", () => {
    expect(safeText(`a ${TOKEN} b ghp_abcDEF123 c Bearer abc.def`)).toBe("a [hidden] b [hidden] c [hidden]");
  });
});

describe("claudeArgs", () => {
  it("allows reading only, asks no questions and loads nothing from outside", () => {
    const a = claudeArgs(job({ model: "claude-x" }), "/p/system.md");
    const at = (flag: string) => a[a.indexOf(flag) + 1];
    expect(at("-p")).toBe("Review it");
    expect(at("--output-format")).toBe("json");
    expect(JSON.parse(at("--json-schema")!)).toEqual(REVIEW_REPORT_SCHEMA);
    expect(at("--tools")).toBe("Read,Grep,Glob");
    // Allowing Read in advance would open files outside of the checkout; without it dontAsk refuses them.
    expect(a).not.toContain("--allowedTools");
    expect(at("--permission-mode")).toBe("dontAsk");
    expect(at("--max-turns")).toBe("12");
    expect(at("--append-system-prompt-file")).toBe("/p/system.md");
    expect(at("--model")).toBe("claude-x");
    for (const f of ["--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config"]) expect(a).toContain(f);
    expect(a).not.toContain("--dangerously-skip-permissions");
    expect(a.join(" ")).not.toMatch(/Bash|Edit|Write|WebFetch/);
    expect(claudeArgs(job(), "/p").includes("--model")).toBe(false);
  });
});

describe("DockerRunner", () => {
  const opts = { oauthToken: TOKEN, image: "quarterstack-runner:1", network: null };

  it("runs a throwaway, locked-down container and keeps the token out of the arguments", async () => {
    const calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
    const proc: Proc = async (file, args, o) => {
      calls.push({ file, args, env: o.env });
      return result({ stdout: okJson({ summary: "ok", findings: [] }) });
    };
    const out = await new DockerRunner({ ...opts, network: "qs-claude-only" }, proc).run(job());
    expect(out).toEqual({ kind: "ok", output: { summary: "ok", findings: [] } });
    const { file, args, env } = calls[0]!;
    expect(file).toBe("docker");
    const text = args.join(" ");
    expect(text).not.toContain(TOKEN);
    expect(args).toEqual(expect.arrayContaining(["run", "--rm", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "256", "--network", "qs-claude-only", "--user", "1000:1000"]));
    expect(args).toContain("/tmp/checkout:/work:ro");
    expect(args.some((a) => /^\/.*:\/qs:ro$/.test(a))).toBe(true);
    expect(args[args.indexOf("-e") + 1]).toBe("HOME=/home/runner");
    expect(args).toContain("CLAUDE_CODE_OAUTH_TOKEN");
    expect(args.indexOf("quarterstack-runner:1")).toBeLessThan(args.indexOf("claude"));
    expect(args).not.toContain("-v/var/run/docker.sock");
    expect(text).not.toContain("docker.sock");
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN);
    expect(Object.keys(env).sort()).toEqual(["CLAUDE_CODE_OAUTH_TOKEN", "HOME", "PATH"]);
  });

  it("throws a report away that carries the token", async () => {
    for (const text of [TOKEN, Buffer.from(TOKEN).toString("base64")]) {
      const stolen = async () => result({ stdout: okJson({ summary: `hello ${text}`, findings: [] }) });
      for (const out of [await new DockerRunner(opts, stolen).run(job()), await new LocalRunner({ oauthToken: TOKEN, bin: "claude" }, stolen).run(job())]) {
        expect(out).toMatchObject({ kind: "failed", reason: expect.stringContaining("Claude token") });
        expect(JSON.stringify(out)).not.toContain(text);
      }
    }
  });

  it("passes no network flag unless one is configured", async () => {
    let seen: string[] = [];
    await new DockerRunner(opts, async (_f, args) => ((seen = args), result({ stdout: okJson({}) }))).run(job());
    expect(seen).not.toContain("--network");
  });

  it("stops the container when the time is up and says so", async () => {
    const calls: string[][] = [];
    const proc: Proc = async (_f, args, o) => {
      calls.push(args);
      if (args[0] === "run") {
        o.onTimeout?.();
        return result({ timedOut: true, code: null });
      }
      return result();
    };
    const out = await new DockerRunner(opts, proc).run(job({ timeoutMs: 120_000 }));
    expect(out).toMatchObject({ kind: "failed", reason: expect.stringContaining("2 minutes") });
    expect(calls.some((c) => c[0] === "kill" && c[1]!.startsWith("qs-review-"))).toBe(true);
  });

  it("refuses to run without a token or with a strange image name, and reports its status", async () => {
    expect(await new DockerRunner({ ...opts, oauthToken: null }, async () => result()).run(job())).toMatchObject({ kind: "failed" });
    expect(await new DockerRunner({ ...opts, image: "x; rm -rf /" }, async () => result()).run(job())).toMatchObject({ kind: "failed" });
    const none = await new DockerRunner({ ...opts, oauthToken: null }, async () => result()).status();
    expect(none).toMatchObject({ ready: false, detail: expect.stringContaining("CLAUDE_CODE_OAUTH_TOKEN") });
    const inside = new DockerRunner({ ...opts, inContainer: true }, async () => result({ stdout: "27.0\n" }));
    expect(await inside.status()).toMatchObject({ ready: false, detail: expect.stringContaining("REVIEW_WORK_DIR") });
    expect(await inside.run(job())).toMatchObject({ kind: "failed", reason: expect.stringContaining("REVIEW_WORK_DIR") });
    const shared = mkdtempSync(join(tmpdir(), "qs-shared-"));
    let mounts: string[] = [];
    const mounted = new DockerRunner({ ...opts, inContainer: true, workDir: shared }, async (_f, args) => ((mounts = args.filter((_a, i) => args[i - 1] === "-v")), result({ stdout: okJson({}) })));
    await mounted.run(job());
    expect(mounts.find((m) => m.endsWith(":/qs:ro"))).toContain(shared);
    const noDocker = await new DockerRunner(opts, async () => result({ startError: "ENOENT", code: null })).status();
    expect(noDocker.detail).toContain("Docker is not available");
    const noImage = await new DockerRunner(opts, async (_f, args) => (args[0] === "version" ? result({ stdout: "27.0\n" }) : result({ code: 1 }))).status();
    expect(noImage).toMatchObject({ ready: false, version: "27.0", detail: expect.stringContaining("docker build") });
    const ready = await new DockerRunner(opts, async () => result({ stdout: "27.0\n" })).status();
    expect(ready).toMatchObject({ kind: "docker", ready: true, version: "27.0" });
  });
});

/** A stand-in for `claude`: prints what the test asks for and records how it was called. */
async function fakeClaude(script: string) {
  const dir = await mkdtemp(join(tmpdir(), "qs-fake-"));
  made.push(dir);
  const bin = join(dir, "claude");
  await writeFile(bin, `#!/bin/sh\n${script}\n`);
  await chmod(bin, 0o755);
  return { bin, dir };
}

describe("LocalRunner with a program standing in for claude", () => {
  it("runs in the checkout with a clean environment and reads the report", async () => {
    const work = await mkdtemp(join(tmpdir(), "qs-work-"));
    made.push(work);
    const { bin } = await fakeClaude(`if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi
pwd > "${work}/pwd.txt"
echo '{"is_error":false,"subtype":"success","structured_output":{"summary":"fine","findings":[]}}'`);
    process.env.SECRET_SERVER_VALUE = "must-not-leak";
    const runner = new LocalRunner({ oauthToken: TOKEN, bin });
    const out = await runner.run(job({ workDir: work }));
    delete process.env.SECRET_SERVER_VALUE;
    expect(out).toEqual({ kind: "ok", output: { summary: "fine", findings: [] } });
    expect((await readFile(join(work, "pwd.txt"), "utf8")).trim()).toBe(await realpath(work));
    expect(await runner.status()).toMatchObject({ kind: "local", ready: true, version: "9.9.9 (Claude Code)" });
  });

  it("does not hand the server's environment to the program", async () => {
    const work = await mkdtemp(join(tmpdir(), "qs-work-"));
    made.push(work);
    const out = join(work, "..", `env-${Date.now()}.txt`);
    made.push(out);
    const { bin } = await fakeClaude(`env > "${out}"\necho '{"structured_output":{"summary":"x","findings":[]}}'`);
    process.env.SECRET_SERVER_VALUE = "must-not-leak";
    process.env.SESSION_SECRET = "must-not-leak-either";
    await new LocalRunner({ oauthToken: TOKEN, bin }).run(job({ workDir: work }));
    delete process.env.SECRET_SERVER_VALUE;
    delete process.env.SESSION_SECRET;
    const env = await readFile(out, "utf8");
    expect(env).toContain(`CLAUDE_CODE_OAUTH_TOKEN=${TOKEN}`);
    expect(env).not.toContain("must-not-leak");
    expect(env).not.toContain("SESSION_SECRET");
    expect(env).not.toContain("ENCRYPTION_KEY");
  });

  it("passes the system prompt as a file and the prompt as text", async () => {
    const work = await mkdtemp(join(tmpdir(), "qs-work-"));
    made.push(work);
    const rec = join(work, "..", `args-${Date.now()}.txt`);
    made.push(rec);
    const { bin } = await fakeClaude(`for a in "$@"; do echo "ARG:$a" >> "${rec}"; done
f=""; while [ $# -gt 0 ]; do if [ "$1" = "--append-system-prompt-file" ]; then f="$2"; fi; shift; done
cat "$f" >> "${rec}"
echo '{"structured_output":{"summary":"x","findings":[]}}'`);
    await new LocalRunner({ oauthToken: TOKEN, bin }).run(job({ workDir: work }));
    const text = await readFile(rec, "utf8");
    expect(text).toContain("ARG:Review it");
    expect(text).toContain("SYSTEM PROMPT");
    expect(text).not.toContain(TOKEN);
  });

  it("reports a reached limit, a crash, junk and a missing program", async () => {
    const work = await mkdtemp(join(tmpdir(), "qs-work-"));
    made.push(work);
    const limit = await fakeClaude(`echo '{"is_error":true,"result":"Claude AI usage limit reached|1900000000"}'`);
    expect(await new LocalRunner({ oauthToken: TOKEN, bin: limit.bin }).run(job({ workDir: work }))).toEqual({ kind: "rate_limited", resetAt: new Date(1_900_000_000_000) });
    const crash = await fakeClaude(`echo "kaboom" >&2; exit 3`);
    expect(await new LocalRunner({ oauthToken: TOKEN, bin: crash.bin }).run(job({ workDir: work }))).toMatchObject({ kind: "failed", reason: expect.stringContaining("code 3") });
    const junk = await fakeClaude(`echo "I would be happy to review this"`);
    expect(await new LocalRunner({ oauthToken: TOKEN, bin: junk.bin }).run(job({ workDir: work }))).toMatchObject({ kind: "failed" });
    expect(await new LocalRunner({ oauthToken: TOKEN, bin: "/nonexistent/claude" }).run(job({ workDir: work }))).toMatchObject({ kind: "failed", reason: expect.stringContaining("could not be started") });
    expect(await new LocalRunner({ oauthToken: TOKEN, bin: "/nonexistent/claude" }).status()).toMatchObject({ ready: false });
    expect(await new LocalRunner({ oauthToken: null, bin: junk.bin }).run(job({ workDir: work }))).toMatchObject({ kind: "failed" });
  });

  it("stops a program that takes too long", async () => {
    const work = await mkdtemp(join(tmpdir(), "qs-work-"));
    made.push(work);
    const slow = await fakeClaude(`sleep 30`);
    const started = Date.now();
    const out = await new LocalRunner({ oauthToken: TOKEN, bin: slow.bin }).run(job({ workDir: work, timeoutMs: 300 }));
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(out).toMatchObject({ kind: "failed", reason: expect.stringContaining("longer than") });
  });
});

describe("choosing the runner", () => {
  const config = (extra: Record<string, unknown>) => configSchema.parse({ QS_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: "sqlite::memory:", ...generateInstanceSecrets(), ...extra });
  it("follows REVIEW_RUNNER", async () => {
    expect(reviewRunnerFor(config({}))).toBeInstanceOf(OffRunner);
    expect(reviewRunnerFor(config({ REVIEW_RUNNER: "docker", CLAUDE_CODE_OAUTH_TOKEN: TOKEN }))).toBeInstanceOf(DockerRunner);
    expect(reviewRunnerFor(config({ REVIEW_RUNNER: "local", CLAUDE_CODE_OAUTH_TOKEN: TOKEN }))).toBeInstanceOf(LocalRunner);
    expect((await new OffRunner().status()).ready).toBe(false);
  });
});
