import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AesGcmCrypto, GitHubService, ProjectService, ulid, type GitHubClient, type RemoteRepo, type ReviewRule, type ReviewRuleId, type ReviewRun, type ReviewRunId, type TrackedRepoId, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlGitHubConnectionRepository, SqlProjectRepository, SqlReviewRuleRepository, SqlReviewRunRepository, SqlTrackedRepoRepository, SqlUserRepository, type Db } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

const client: GitHubClient = {
  async viewer() {
    return { id: "1", login: "ana", name: null };
  },
  async listRepositories() {
    return { items: [], truncated: false };
  },
  async getRepository(_t, full): Promise<RemoteRepo> {
    const [owner, name] = full.split("/") as [string, string];
    return { id: String(full.length), fullName: full, owner, ownerType: "User", name, private: false, archived: false, defaultBranch: "main", description: null };
  },
  async listPullRequests() {
    return { items: [], truncated: false };
  },
  async listIssues() {
    return { items: [], truncated: false };
  },
};

describe.each(dialects)("reviews on %s", (_n, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  let repo: TrackedRepoId;
  let rules: SqlReviewRuleRepository;
  let runs: SqlReviewRunRepository;
  const t = (n: number) => new Date(Date.UTC(2026, 11, 1, 12, n));

  async function user(label: string): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `${label}-${ulid()}@example.org`, name: label, role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }

  const rule = (owner: UserId, over: Partial<ReviewRule> = {}): ReviewRule => ({ id: ulid() as ReviewRuleId, ownerId: owner, name: "R", repoPattern: "ana/*", basePattern: "main", skillId: null, active: true, autoPost: false, requestChanges: false, createdAt: t(0), updatedAt: t(0), ...over });
  const run = (owner: UserId, over: Partial<ReviewRun> = {}): ReviewRun => ({
    id: ulid() as ReviewRunId,
    ownerId: owner,
    repositoryId: repo,
    repoFullName: "ana/site",
    pullNumber: 7,
    pullTitle: "T",
    ruleId: null,
    skillId: null,
    skillName: "default-review",
    skillVersion: null,
    headSha: "a".repeat(40),
    baseRef: "main",
    status: "queued",
    step: "queued",
    error: null,
    report: null,
    commentable: {},
    autoPost: false,
    requestChanges: false,
    postedEvent: null,
    postedUrl: null,
    postedComments: null,
    postedAt: null,
    createdAt: t(1),
    startedAt: null,
    finishedAt: null,
    ...over,
  });

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    a = await user("ana");
    b = await user("bo");
    const crypto = new AesGcmCrypto(Buffer.alloc(32, 9).toString("base64"));
    const clock = { now: () => t(0) };
    const github = new GitHubService(new SqlGitHubConnectionRepository(db), new SqlTrackedRepoRepository(db), new SqlProjectRepository(db), client, crypto, clock);
    void ProjectService;
    const c = await github.connect(a, { token: "t", scopes: "repo" });
    repo = (await github.select(a, c.id, ["ana/site"]))[0]!.id;
    rules = new SqlReviewRuleRepository(db);
    runs = new SqlReviewRunRepository(db);
  });
  afterAll(async () => db.close());

  it("saves, changes and lists rules per owner", async () => {
    const r1 = rule(a, { name: "One", createdAt: t(1) });
    const r2 = rule(a, { name: "Two", createdAt: t(2), active: false, autoPost: true, requestChanges: true });
    await rules.save(r2);
    await rules.save(r1);
    await rules.save(rule(b, { name: "Other" }));
    expect((await rules.list(a)).map((r) => r.name)).toEqual(["One", "Two"]);
    expect(await rules.find(a, r2.id)).toMatchObject({ active: false, autoPost: true, requestChanges: true, skillId: null });
    expect(await rules.find(b, r2.id)).toBeNull();
    await rules.save({ ...r1, name: "One!", basePattern: "release/*", updatedAt: t(5) });
    expect(await rules.find(a, r1.id)).toMatchObject({ name: "One!", basePattern: "release/*", createdAt: t(1), updatedAt: t(5) });
    await rules.remove(b, r1.id);
    expect(await rules.find(a, r1.id)).not.toBeNull();
    await rules.remove(a, r1.id);
    expect(await rules.find(a, r1.id)).toBeNull();
  });

  it("keeps a run after its rule is deleted", async () => {
    const r = rule(a);
    await rules.save(r);
    const x = run(a, { ruleId: r.id });
    await runs.insert(x);
    await rules.remove(a, r.id);
    expect(await runs.find(a, x.id)).toMatchObject({ id: x.id, ruleId: null });
  });

  it("stores runs with report, dates and a commentable map, and hides them from others", async () => {
    const report = { summary: "s", findings: [{ path: "a.ts", line: 3, severity: "hint" as const, title: null, text: "t" }] };
    const x = run(a, { status: "done", report, commentable: { "a.ts": [[1, 5]] }, startedAt: t(2), finishedAt: t(3), headSha: "d".repeat(40) });
    await runs.insert(x);
    expect(await runs.find(a, x.id)).toEqual(x);
    expect(await runs.find(b, x.id)).toBeNull();
    expect((await runs.list(b, {})).length).toBe(0);
  });

  it("changes a run only from the expected state", async () => {
    const x = run(a, { headSha: "e".repeat(40) });
    await runs.insert(x);
    expect(await runs.update(a, x.id, ["running"], { status: "done" })).toBe(false);
    expect(await runs.update(b, x.id, ["queued"], { status: "running" })).toBe(false);
    expect(await runs.update(a, x.id, ["queued"], { status: "running", step: "reviewing", startedAt: t(4) })).toBe(true);
    expect(await runs.update(a, x.id, ["queued"], { status: "running" })).toBe(false);
    const posting = await Promise.all([runs.update(a, x.id, ["running"], { status: "posting" }), runs.update(a, x.id, ["running"], { status: "posting" })]);
    expect(posting.filter(Boolean)).toHaveLength(1);
    expect(await runs.find(a, x.id)).toMatchObject({ status: "posting", step: "reviewing", startedAt: t(4) });
    await runs.update(a, x.id, ["posting"], { status: "posted", postedEvent: "COMMENT", postedUrl: "https://x", postedComments: 2, postedAt: t(9), step: null });
    expect(await runs.find(a, x.id)).toMatchObject({ status: "posted", postedEvent: "COMMENT", postedComments: 2, postedAt: t(9), step: null });
  });

  it("finds the review of a commit unless it failed, and filters lists newest first", async () => {
    const sha = "f".repeat(40);
    const failed = run(a, { headSha: sha, status: "failed", createdAt: t(10), pullNumber: 11 });
    const good = run(a, { headSha: sha, status: "done", createdAt: t(11), pullNumber: 11 });
    await runs.insert(failed);
    await runs.insert(good);
    expect((await runs.findForCommit(a, repo, 11, sha))?.id).toBe(good.id);
    await runs.update(a, good.id, ["done"], { status: "failed" });
    expect(await runs.findForCommit(a, repo, 11, sha)).toBeNull();
    expect((await runs.list(a, { repositoryId: repo, pullNumber: 11 })).map((r) => r.id)).toEqual([good.id, failed.id]);
    expect((await runs.list(a, { pullNumber: 11, status: ["failed"], limit: 1 })).map((r) => r.id)).toEqual([good.id]);
  });

  it("lists queued runs and fails interrupted ones", async () => {
    const q = run(a, { headSha: "1".repeat(40), pullNumber: 21, createdAt: t(20) });
    const r = run(a, { headSha: "2".repeat(40), pullNumber: 22, status: "running", createdAt: t(21) });
    const p = run(a, { headSha: "3".repeat(40), pullNumber: 23, status: "posting", createdAt: t(22) });
    const d = run(a, { headSha: "4".repeat(40), pullNumber: 24, status: "done", createdAt: t(23) });
    for (const x of [q, r, p, d]) await runs.insert(x);
    expect((await runs.queued()).map((x) => x.id)).toContain(q.id);
    const n = await runs.failRunning("stopped", t(30));
    expect(n).toBeGreaterThanOrEqual(2);
    expect(await runs.find(a, r.id)).toMatchObject({ status: "failed", error: "stopped", finishedAt: t(30), step: null });
    expect(await runs.find(a, p.id)).toMatchObject({ status: "failed" });
    expect((await runs.find(a, d.id))?.status).toBe("done");
    expect((await runs.find(a, q.id))?.status).toBe("queued");
  });
});
