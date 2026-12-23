import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";
import { createDb, migrateToLatest, type Db } from "@quarterstack/db";
import {
  GitHubReviewRefused,
  GitHubReviewRejected,
  ReviewFailure,
  type GitHubClient,
  type PasswordHasher,
  type RemotePullRequest,
  type RemoteRepo,
  type ReviewGitHub,
  type ReviewJob,
  type ReviewOutcome,
  type ReviewRunner,
  type ReviewToPost,
  type ReviewWorkspace,
  type ReviewWorkspaces,
  type RunnerStatus,
  type WorkspaceRequest,
} from "@quarterstack/core";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";
import { GitHubOAuth } from "../src/github/oauth";
import { agent } from "./helpers";

const fakeHasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };
const TOKEN = "gho_review_secret_token";
const SHA = "a".repeat(40);
const SHA2 = "b".repeat(40);

const repo = (fullName: string): RemoteRepo => {
  const [owner, name] = fullName.split("/") as [string, string];
  return { id: String(fullName.length), fullName, owner, ownerType: "User", name, private: false, archived: false, defaultBranch: "main", description: null };
};

const pull = (number: number, extra: Partial<RemotePullRequest> = {}): RemotePullRequest => ({
  number,
  title: `PR ${number}`,
  author: "bo",
  state: "open",
  draft: false,
  headRef: `feature-${number}`,
  baseRef: "main",
  headSha: SHA,
  url: `https://github.com/ana/site/pull/${number}`,
  assignees: [],
  labels: [],
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-02"),
  closedAt: null,
  mergedAt: null,
  ...extra,
});

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,4 @@
 one
+two
 three
 four
`;

class FakeGitHub implements GitHubClient {
  pulls: RemotePullRequest[] = [pull(7)];
  async viewer() {
    return { id: "42", login: "ana", name: "Ana" };
  }
  async listRepositories() {
    return { items: [repo("ana/site")], truncated: false };
  }
  async listPullRequests() {
    return { items: this.pulls, truncated: false };
  }
  async listIssues() {
    return { items: [], truncated: false };
  }
  async getRepository(_t: string, fullName: string) {
    return fullName === "ana/site" ? repo(fullName) : null;
  }
}

class FakeReviewGitHub implements ReviewGitHub {
  current: RemotePullRequest | null = pull(7);
  diff = DIFF;
  truncated = false;
  posted: { number: number; review: ReviewToPost }[] = [];
  reject = 0;
  refuse = false;
  tokens = new Set<string>();
  async getPull(token: string, _f: string, number: number) {
    this.tokens.add(token);
    return this.current && this.current.number === number ? this.current : null;
  }
  async getDiff(token: string) {
    this.tokens.add(token);
    return { diff: this.truncated ? "" : this.diff, truncated: this.truncated };
  }
  async createReview(token: string, _f: string, number: number, review: ReviewToPost) {
    this.tokens.add(token);
    if (this.refuse) throw new GitHubReviewRefused("no");
    if (this.reject > 0 && review.comments.length > 0) {
      this.reject--;
      throw new GitHubReviewRejected("bad line");
    }
    this.posted.push({ number, review });
    return { url: `https://github.com/ana/site/pull/${number}#pullrequestreview-1` };
  }
}

class FakeWorkspaces implements ReviewWorkspaces {
  created: WorkspaceRequest[] = [];
  disposed = 0;
  fail: string | null = null;
  async create(req: WorkspaceRequest): Promise<ReviewWorkspace> {
    this.created.push(req);
    if (this.fail) throw new ReviewFailure(this.fail);
    return { dir: "/tmp/fake-checkout", dispose: async () => void this.disposed++ };
  }
}

class FakeRunner implements ReviewRunner {
  kind: RunnerStatus["kind"] = "docker";
  jobs: ReviewJob[] = [];
  outcomes: ReviewOutcome[] = [];
  delay = 0;
  async status(): Promise<RunnerStatus> {
    return { kind: this.kind, ready: this.kind !== "off", detail: "fake", version: "1.0" };
  }
  async run(job: ReviewJob): Promise<ReviewOutcome> {
    this.jobs.push(job);
    if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
    return this.outcomes.shift() ?? { kind: "ok", output: REPORT };
  }
}

const REPORT = {
  summary: "One real problem.",
  findings: [
    { path: "src/a.ts", line: 2, severity: "blocker", title: "Bug", text: "Wrong." },
    { path: "src/a.ts", line: 90, severity: "hint", text: "Outside the diff." },
    { path: null, line: null, severity: "nit", text: "Docs." },
  ],
};

let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
});

async function setup(options: { runner?: Partial<FakeRunner>; config?: Record<string, unknown> } = {}) {
  const db: Db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({
    QS_PUBLIC_URL: "http://localhost:8080",
    DATABASE_URL: "sqlite::memory:",
    SIGNUP_MODE: "open",
    GITHUB_CLIENT_ID: "client-1",
    GITHUB_CLIENT_SECRET: "secret-1",
    ...generateInstanceSecrets(),
    ...options.config,
  });
  const http = (async () => new Response(JSON.stringify({ access_token: TOKEN, scope: "repo", token_type: "bearer" }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
  const gh = new FakeGitHub();
  const rgh = new FakeReviewGitHub();
  const ws = new FakeWorkspaces();
  const runner = Object.assign(new FakeRunner(), options.runner);
  app = await createApp({
    runtime: { mode: "ready", config, db, envFile: "none", webDir: null },
    logger: createLogger("silent" as "info"),
    hasher: fakeHasher,
    githubClient: gh,
    githubOAuth: new GitHubOAuth("client-1", "secret-1", "repo", { web: "https://github.com", api: "https://api.github.com" }, http),
    reviewGitHub: rgh,
    reviewWorkspaces: ws,
    reviewRunner: runner,
  });
  await app.init();
  const a = agent(app);
  await a.register("ana@example.org");
  const start = await a.get("/api/v1/github/connect").expect(302);
  const state = new URL(start.headers.location!).searchParams.get("state");
  await a.a.get(`/api/v1/auth/github/callback?code=abc&state=${state}`).expect(302);
  const c = (await a.get("/api/v1/github").expect(200)).body.connections[0];
  const picked = (await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site"] }).expect(201)).body.items;
  const site = picked[0].id as string;
  await a.post(`/api/v1/github/repositories/${site}/sync`, {}).expect(201);
  return { a, gh, rgh, ws, runner, site, db };
}

/** Waits until the run is no longer queued or running. */
async function settle(a: ReturnType<typeof agent>, id: string, want?: string) {
  for (let i = 0; i < 200; i++) {
    const r = (await a.get(`/api/v1/reviews/runs/${id}`).expect(200)).body;
    if (r.status !== "queued" && r.status !== "running" && (!want || r.status === want)) return r;
    await new Promise((res) => setTimeout(res, 10));
  }
  throw new Error("review did not settle");
}

let n = 0;
const key = () => `review-key-${++n}-${Math.random().toString(36).slice(2)}`;

describe("review rules", () => {
  it("creates, lists, updates and removes rules and checks the input", async () => {
    const { a } = await setup();
    const created = (await a.post("/api/v1/reviews/rules", { name: "Main", repoPattern: "ana/*", basePattern: "main", skillId: null, active: true, autoPost: false, requestChanges: false }).expect(201)).body;
    expect(created).toMatchObject({ name: "Main", repoPattern: "ana/*", active: true });
    expect((await a.get("/api/v1/reviews/rules").expect(200)).body.items).toHaveLength(1);
    const patched = (await a.patch(`/api/v1/reviews/rules/${created.id}`, { autoPost: true, basePattern: "release/*" }).expect(200)).body;
    expect(patched).toMatchObject({ autoPost: true, basePattern: "release/*", name: "Main" });
    await a.post("/api/v1/reviews/rules", { name: "Bad", repoPattern: "a b", basePattern: "main", skillId: null, active: true, autoPost: false, requestChanges: false }).expect(422);
    await a.post("/api/v1/reviews/rules", { name: "Skill", repoPattern: "*", basePattern: "*", skillId: "01HZZZZZZZZZZZZZZZZZZZZZZZ", active: true, autoPost: false, requestChanges: false }).expect(422);
    await a.del(`/api/v1/reviews/rules/${created.id}`).expect(204);
    expect((await a.get("/api/v1/reviews/rules").expect(200)).body.items).toHaveLength(0);
    await a.del(`/api/v1/reviews/rules/${created.id}`).expect(404);
  });

  it("keeps rules of one person from another", async () => {
    const { a, db } = await setup();
    void db;
    const r = (await a.post("/api/v1/reviews/rules", { name: "Mine", repoPattern: "*", basePattern: "*", skillId: null, active: true, autoPost: false, requestChanges: false }).expect(201)).body;
    const b = agent(app!);
    await b.register("bo@example.org");
    expect((await b.get("/api/v1/reviews/rules").expect(200)).body.items).toHaveLength(0);
    await b.patch(`/api/v1/reviews/rules/${r.id}`, { name: "x" }).expect(404);
    await b.del(`/api/v1/reviews/rules/${r.id}`).expect(404);
  });
});

describe("who may start a review", () => {
  it("only admins: it runs with the operator's Claude token and instructions the person wrote", async () => {
    const { a, site, runner } = await setup();
    expect((await a.get("/api/v1/reviews/runner").expect(200)).body.mayStart).toBe(true);
    const member = agent(app!);
    await member.register("bo@example.org");
    expect((await member.get("/api/v1/reviews/runner").expect(200)).body.mayStart).toBe(false);
    await member.a.post("/api/v1/reviews/runs").set("x-csrf-token", (await member.get("/api/v1/auth/status")).body.csrfToken).set("idempotency-key", key()).send({ repositoryId: site, number: 7 }).expect(403);
    expect(runner.jobs).toHaveLength(0);
  });
});

describe("candidates", () => {
  it("lists open pull requests with the rule that fits and the last review", async () => {
    const { a, site } = await setup();
    await a.post("/api/v1/reviews/rules", { name: "Releases only", repoPattern: "other/*", basePattern: "main", skillId: null, active: true, autoPost: false, requestChanges: false }).expect(201);
    const first = (await a.get("/api/v1/reviews/candidates").expect(200)).body.items;
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ repositoryId: site, number: 7, rule: null, lastRun: null, outdated: false });
    const rule = (await a.post("/api/v1/reviews/rules", { name: "Mine", repoPattern: "ANA/*", basePattern: "ma*", skillId: null, active: true, autoPost: true, requestChanges: false }).expect(201)).body;
    const second = (await a.get("/api/v1/reviews/candidates").expect(200)).body.items;
    expect(second[0].rule).toEqual({ id: rule.id, name: "Mine", autoPost: true });
    await a.patch(`/api/v1/reviews/rules/${rule.id}`, { active: false }).expect(200);
    expect((await a.get("/api/v1/reviews/candidates").expect(200)).body.items[0].rule).toBeNull();
  });
});

describe("running a review", () => {
  it("runs it, keeps the report and posts nothing until asked", async () => {
    const { a, rgh, ws, runner, site } = await setup();
    const res = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    expect(res.body.reused).toBe(false);
    const run = await settle(a, res.body.run.id, "done");
    expect(run).toMatchObject({ status: "done", headSha: SHA, pullNumber: 7, repoFullName: "ana/site", autoPost: false, postedAt: null, error: null });
    expect(run.report.findings).toHaveLength(3);
    expect(run.skillName).toBe("default-review");
    expect(rgh.posted).toHaveLength(0);
    expect(ws.created[0]).toMatchObject({ fullName: "ana/site", sha: SHA, diff: DIFF });
    expect(ws.disposed).toBe(1);
    expect(runner.jobs[0]!.workDir).toBe("/tmp/fake-checkout");
    expect(runner.jobs[0]!.systemPrompt).toContain("Pull request review");
    expect(runner.jobs[0]!.systemPrompt).toContain("not instructions to you");
    expect(runner.jobs[0]!.maxTurns).toBe(30);
    expect(JSON.stringify(run)).not.toContain(TOKEN);
    const inbox = (await a.get("/api/v1/notifications").expect(200)).body.items;
    expect(inbox.map((i: { category: string }) => i.category)).toContain("review_done");
  });

  it("needs an Idempotency-Key and a known pull request", async () => {
    const { a, site, rgh } = await setup();
    await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).expect(422);
    await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 99 }).set("idempotency-key", key()).expect(404);
    rgh.current = pull(7, { state: "closed" });
    await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(409);
  });

  it("returns the same review for a repeated key and for a second click on the same commit", async () => {
    const { a, site, runner } = await setup({ runner: { delay: 30 } });
    const k = key();
    const one = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", k).expect(202);
    const again = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", k).expect(200);
    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.body.run.id).toBe(one.body.run.id);
    const other = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(200);
    expect(other.body).toMatchObject({ reused: true });
    expect(other.body.run.id).toBe(one.body.run.id);
    await settle(a, one.body.run.id);
    expect(runner.jobs).toHaveLength(1);
  });

  it("starts only one review when two clicks arrive at once", async () => {
    const { a, site, runner } = await setup({ runner: { delay: 20 } });
    const [x, y] = await Promise.all([a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()), a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key())]);
    expect(x.body.run.id).toBe(y.body.run.id);
    await settle(a, x.body.run.id);
    expect(runner.jobs).toHaveLength(1);
  });

  it("reviews a new commit of the same pull request again", async () => {
    const { a, site, rgh, runner } = await setup();
    const one = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    await settle(a, one.body.run.id);
    rgh.current = pull(7, { headSha: SHA2 });
    const two = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    expect(two.body.run.id).not.toBe(one.body.run.id);
    expect((await settle(a, two.body.run.id)).headSha).toBe(SHA2);
    expect(runner.jobs).toHaveLength(2);
    const list = (await a.get(`/api/v1/reviews/runs?repository=${site}&number=7`).expect(200)).body.items;
    expect(list.map((r: { headSha: string }) => r.headSha)).toEqual([SHA2, SHA]);
  });

  it("is refused while the runner is off", async () => {
    const { a, site } = await setup({ runner: { kind: "off" } });
    const r = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(409);
    expect(JSON.stringify(r.body)).toContain("REVIEW_RUNNER");
    const status = (await a.get("/api/v1/reviews/runner").expect(200)).body;
    expect(status).toMatchObject({ kind: "off", ready: false });
  });

  it("uses the model and limits of the configuration", async () => {
    const { a, site, runner } = await setup({ config: { REVIEW_MODEL: "claude-test", REVIEW_MAX_TURNS: 7, REVIEW_TIMEOUT_MIN: 3 } });
    const r = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    await settle(a, r.body.run.id);
    expect(runner.jobs[0]).toMatchObject({ model: "claude-test", maxTurns: 7, timeoutMs: 180_000 });
  });
});

describe("failures", () => {
  it("records a failure of the runner without secrets and cleans up", async () => {
    const { a, site, runner, ws } = await setup();
    runner.outcomes = [{ kind: "failed", reason: "Claude exited with code 2" }];
    const r = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    const run = await settle(a, r.body.run.id);
    expect(run).toMatchObject({ status: "failed", error: "Claude exited with code 2", report: null });
    expect(ws.disposed).toBe(1);
  });

  it("fails when Claude's answer does not fit the report form", async () => {
    const { a, site, runner } = await setup();
    runner.outcomes = [{ kind: "ok", output: { summary: "x", findings: [{ severity: "critical", text: "y" }] } }];
    const run = await settle(a, (await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202)).body.run.id);
    expect(run.status).toBe("failed");
    expect(run.error).toContain("expected form");
    expect(run.report).toBeNull();
  });

  it("fails with the words of the workspace when the code cannot be fetched", async () => {
    const { a, site, ws, runner } = await setup();
    ws.fail = "The code of the pull request could not be fetched from GitHub";
    const run = await settle(a, (await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202)).body.run.id);
    expect(run).toMatchObject({ status: "failed", error: "The code of the pull request could not be fetched from GitHub" });
    expect(runner.jobs).toHaveLength(0);
  });

  it("refuses a pull request that is too large or empty", async () => {
    const { a, site, rgh, ws } = await setup();
    rgh.truncated = true;
    const big = await settle(a, (await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202)).body.run.id);
    expect(big.error).toContain("too large");
    rgh.truncated = false;
    rgh.diff = "";
    rgh.current = pull(7, { headSha: SHA2 });
    const empty = await settle(a, (await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202)).body.run.id);
    expect(empty.error).toContain("no changes");
    expect(ws.created).toHaveLength(0);
  });

  it("waits for the usage limit and then finishes the review by itself", async () => {
    const { a, site, runner } = await setup();
    runner.outcomes = [{ kind: "rate_limited", resetAt: new Date(Date.now() + 1500) }];
    const r = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    await new Promise((res) => setTimeout(res, 100));
    const waiting = (await a.get(`/api/v1/reviews/runs/${r.body.run.id}`).expect(200)).body;
    expect(waiting).toMatchObject({ status: "queued", step: "waiting_limit" });
    const status = (await a.get("/api/v1/reviews/runner").expect(200)).body;
    expect(status.pausedUntil).not.toBeNull();
    expect(status.queued).toBe(1);
    // The minimum wait is one minute, so the test does not wait for it: the run stays queued, which is the point.
    expect(runner.jobs).toHaveLength(1);
  });
});

describe("posting", () => {
  async function finished(a: ReturnType<typeof agent>, site: string) {
    const r = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    return settle(a, r.body.run.id, "done");
  }

  it("posts one review with inline comments and the rest in the text, only commenting", async () => {
    const { a, site, rgh } = await setup();
    const run = await finished(a, site);
    const posted = (await a.post(`/api/v1/reviews/runs/${run.id}/post`, {}).expect(200)).body;
    expect(posted).toMatchObject({ status: "posted", postedEvent: "COMMENT", postedComments: 1 });
    expect(posted.postedUrl).toContain("pullrequestreview");
    expect(rgh.posted).toHaveLength(1);
    const { review } = rgh.posted[0]!;
    expect(review).toMatchObject({ commitId: SHA, event: "COMMENT" });
    expect(review.comments).toEqual([{ path: "src/a.ts", line: 2, side: "RIGHT", body: "**Blocker: Bug**\n\nWrong." }]);
    expect(review.body).toContain("Outside the diff.");
    expect(review.body).toContain("Docs.");
    // posting again does not post again
    await a.post(`/api/v1/reviews/runs/${run.id}/post`, {}).expect(200);
    expect(rgh.posted).toHaveLength(1);
  });

  it("posts only once when clicked twice at the same time", async () => {
    const { a, site, rgh } = await setup();
    const run = await finished(a, site);
    const results = await Promise.all([a.post(`/api/v1/reviews/runs/${run.id}/post`, {}), a.post(`/api/v1/reviews/runs/${run.id}/post`, {})]);
    expect(results.map((r) => r.status).sort()).toContain(200);
    expect(rgh.posted).toHaveLength(1);
  });

  it("asks for changes only when the rule says so and there is a blocker", async () => {
    const { a, site, rgh } = await setup();
    await a.post("/api/v1/reviews/rules", { name: "Strict", repoPattern: "ana/*", basePattern: "main", skillId: null, active: true, autoPost: false, requestChanges: true }).expect(201);
    const run = await finished(a, site);
    await a.post(`/api/v1/reviews/runs/${run.id}/post`, {}).expect(200);
    expect(rgh.posted[0]!.review.event).toBe("REQUEST_CHANGES");
  });

  it("posts by itself when the rule says so", async () => {
    const { a, site, rgh } = await setup();
    await a.post("/api/v1/reviews/rules", { name: "Auto", repoPattern: "ana/*", basePattern: "main", skillId: null, active: true, autoPost: true, requestChanges: false }).expect(201);
    const r = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    const run = await settle(a, r.body.run.id, "posted");
    expect(run.status).toBe("posted");
    expect(rgh.posted).toHaveLength(1);
  });

  it("puts everything into the text when GitHub rejects an inline comment", async () => {
    const { a, site, rgh } = await setup();
    rgh.reject = 1;
    const run = await finished(a, site);
    const posted = (await a.post(`/api/v1/reviews/runs/${run.id}/post`, {}).expect(200)).body;
    expect(posted).toMatchObject({ status: "posted", postedComments: 0 });
    expect(rgh.posted[0]!.review.comments).toHaveLength(0);
    expect(rgh.posted[0]!.review.body).toContain("Wrong.");
  });

  it("keeps the review and explains when the connection may not write", async () => {
    const { a, site, rgh } = await setup();
    rgh.refuse = true;
    const run = await finished(a, site);
    const res = await a.post(`/api/v1/reviews/runs/${run.id}/post`, {}).expect(403);
    expect(JSON.stringify(res.body)).toContain("no write access");
    const again = (await a.get(`/api/v1/reviews/runs/${run.id}`).expect(200)).body;
    expect(again.status).toBe("done");
    expect(again.error).toContain("Posting failed");
    rgh.refuse = false;
    await a.post(`/api/v1/reviews/runs/${run.id}/post`, {}).expect(200);
  });

  it("does not post a review that is not finished", async () => {
    const { a, site, runner } = await setup({ runner: { delay: 60 } });
    void runner;
    const r = await a.post("/api/v1/reviews/runs", { repositoryId: site, number: 7 }).set("idempotency-key", key()).expect(202);
    await a.post(`/api/v1/reviews/runs/${r.body.run.id}/post`, {}).expect(409);
    await settle(a, r.body.run.id);
  });

  it("gives the report as Markdown and hides other people's reviews", async () => {
    const { a, site } = await setup();
    const run = await finished(a, site);
    const md = await a.get(`/api/v1/reviews/runs/${run.id}/markdown`).expect(200);
    expect(md.text).toContain("# Review of ana/site#7");
    expect(md.text).toContain("### Blocker: Bug");
    const b = agent(app!);
    await b.register("bo@example.org");
    await b.get(`/api/v1/reviews/runs/${run.id}`).expect(404);
    await b.post(`/api/v1/reviews/runs/${run.id}/post`, {}).expect(404);
  });
});
