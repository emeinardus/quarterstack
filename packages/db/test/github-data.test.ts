import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AesGcmCrypto,
  GitHubDataService,
  GitHubWebhookService,
  GitHubRepoGone,
  GitHubService,
  GitHubTokenRejected,
  ProjectService,
  TaskService,
  ulid,
  type GitHubClient,
  type ListOptions,
  type RemoteIssue,
  type RemotePullRequest,
  type RemoteRepo,
  type User,
  type UserId,
} from "@quarterstack/core";
import {
  createDb,
  migrateToLatest,
  SqlGitHubConnectionRepository,
  SqlGitHubDataRepository,
  SqlAreaRepository,
  SqlProjectRepository,
  SqlTaskRepository,
  SqlTrackedRepoRepository,
  SqlUserRepository,
  type Db,
} from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

const day = (d: number) => new Date(Date.UTC(2026, 11, d, 12));
const pr = (number: number, extra: Partial<RemotePullRequest> = {}): RemotePullRequest => ({
  number, title: `PR ${number}`, author: "ana", state: "open", draft: false, headRef: `feat-${number}`, baseRef: "main", headSha: `sha${number}`,
  url: `https://github.com/ana/site/pull/${number}`, assignees: [], labels: [], createdAt: day(1), updatedAt: day(2), closedAt: null, mergedAt: null, ...extra,
});
const issue = (number: number, extra: Partial<RemoteIssue> = {}): RemoteIssue => ({
  number, title: `Issue ${number}`, author: "bo", state: "open", url: `https://github.com/ana/site/issues/${number}`, assignees: ["ana"], labels: ["bug"],
  createdAt: day(1), updatedAt: day(2), closedAt: null, ...extra,
});

class FakeClient implements GitHubClient {
  pulls: RemotePullRequest[] = [];
  issues: RemoteIssue[] = [];
  truncated = false;
  fail: Error | null = null;
  seen: { kind: string; full: string; options?: ListOptions }[] = [];
  async viewer() { return { id: "1", login: "ana", name: null }; }
  async listRepositories() { return { items: [], truncated: false }; }
  async getRepository(_t: string, full: string): Promise<RemoteRepo> {
    const [owner, name] = full.split("/") as [string, string];
    return { id: String([...full].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1_000_003, 7)), fullName: full, owner, ownerType: "User", name, private: false, archived: false, defaultBranch: "main", description: null };
  }
  async listPullRequests(_t: string, full: string, options?: ListOptions) {
    this.seen.push({ kind: "pulls", full, options });
    if (this.fail) throw this.fail;
    return { items: this.pulls, truncated: this.truncated };
  }
  async listIssues(_t: string, full: string, options?: ListOptions) {
    this.seen.push({ kind: "issues", full, options });
    if (this.fail) throw this.fail;
    return { items: this.issues, truncated: false };
  }
}

describe.each(dialects)("GitHub pull requests and issues on %s", (_name, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  let now = day(10);
  const clock = { now: () => now };
  let client: FakeClient;
  let github: GitHubService;
  let data: GitHubDataService;
  let projects: ProjectService;
  let tasks: TaskService;
  let connectionId: string;
  const crypto = new AesGcmCrypto(Buffer.alloc(32, 9).toString("base64"));

  async function user(): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `gd-${ulid()}@example.org`, name: "x", role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    a = await user();
    b = await user();
    client = new FakeClient();
    const connections = new SqlGitHubConnectionRepository(db);
    const repos = new SqlTrackedRepoRepository(db);
    const projectRepo = new SqlProjectRepository(db);
    projects = new ProjectService(projectRepo, clock, new SqlAreaRepository(db));
    tasks = new TaskService(new SqlTaskRepository(db), projectRepo, clock);
    github = new GitHubService(connections, repos, projectRepo, client, crypto, clock);
    data = new GitHubDataService(connections, repos, new SqlGitHubDataRepository(db), client, crypto, clock, tasks);
    connectionId = (await github.connect(a, { token: "t", scopes: "repo" })).id;
  });
  afterAll(async () => db.close());

  const track = async (name: string) => (await github.select(a, connectionId as never, [name]))[0]!;

  it("copies pull requests and issues and remembers when", async () => {
    const site = await track("ana/site");
    client.pulls = [pr(2, { labels: ["wip"], assignees: ["bo"] }), pr(1, { state: "merged", mergedAt: day(3), closedAt: day(3), updatedAt: day(3) })];
    client.issues = [issue(5), issue(4, { state: "closed", closedAt: day(2) })];
    const r = await data.sync(a, site.id);
    expect(r).toMatchObject({ fullName: "ana/site", pullRequests: 2, issues: 2, truncated: false });
    expect(client.seen.map((s) => [s.kind, s.options?.since])).toEqual([["pulls", undefined], ["issues", undefined]]);

    const open = await data.pullRequests(a, { repositoryId: site.id, state: ["open"] });
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ number: 2, repoFullName: "ana/site", labels: ["wip"], assignees: ["bo"], draft: false, headRef: "feat-2" });
    expect((await data.pullRequests(a, { state: ["merged"] }))[0]).toMatchObject({ number: 1, mergedAt: day(3) });
    expect((await data.issues(a, { state: ["open"] })).map((i) => i.number)).toEqual([5]);
    expect((await github.listRepositories(a)).find((x) => x.id === site.id)).toMatchObject({ syncedAt: now, syncError: null });
  });

  it("asks only for what changed since last time and updates existing rows", async () => {
    const [site] = (await github.listRepositories(a)).filter((r) => r.fullName === "ana/site");
    now = day(11);
    client.seen = [];
    client.pulls = [pr(2, { state: "merged", mergedAt: day(11), updatedAt: day(11), draft: true })];
    client.issues = [];
    await data.sync(a, site!.id);
    const since = client.seen[0]!.options!.since!;
    expect(since.getTime()).toBe(day(10).getTime() - 5 * 60_000);
    const all = await data.pullRequests(a, { repositoryId: site!.id });
    expect(all.map((p) => [p.number, p.state, p.draft])).toEqual([[2, "merged", true], [1, "merged", false]]);
    expect((await data.issues(a, {})).length).toBe(2);
  });

  it("reports a cut-off sync", async () => {
    const [site] = await github.listRepositories(a);
    client.truncated = true;
    expect((await data.sync(a, site!.id)).truncated).toBe(true);
    client.truncated = false;
  });

  it("filters by project and keeps people apart", async () => {
    const [site] = (await github.listRepositories(a)).filter((r) => r.fullName === "ana/site");
    const p = await projects.create(a, { name: "Website" });
    await github.link(a, site!.id, p.id);
    expect((await data.pullRequests(a, { projectId: p.id })).every((x) => x.projectId === p.id)).toBe(true);
    expect(await data.pullRequests(a, { projectId: "nope" as never })).toEqual([]);
    expect(await data.pullRequests(b, {})).toEqual([]);
    expect(await data.issues(b, {})).toEqual([]);
    await expect(data.sync(b, site!.id)).rejects.toMatchObject({ type: "not_found" });
  });

  it("makes a task from an issue once, in the repository's project", async () => {
    const [issue5] = (await data.issues(a, { state: ["open"] }));
    const first = await data.issueToTask(a, issue5!.id);
    expect(first.created).toBe(true);
    expect(first.task).toMatchObject({ title: "Issue 5", status: "open", githubIssueId: "ana/site#5" });
    expect(first.task.description).toContain("https://github.com/ana/site/issues/5");
    const again = await data.issueToTask(a, issue5!.id);
    expect(again).toMatchObject({ created: false, task: { id: first.task.id } });
    const [closed] = await data.issues(a, { state: ["closed"] });
    expect((await data.issueToTask(a, closed!.id)).task.status).toBe("done");
    await expect(data.issueToTask(b, issue5!.id)).rejects.toMatchObject({ type: "not_found" });
  });

  it("refuses to make a task when the repository has no project", async () => {
    const lone = await track("ana/lone");
    client.issues = [issue(9)];
    client.pulls = [];
    await data.sync(a, lone.id);
    const [i] = await data.issues(a, { repositoryId: lone.id });
    await expect(data.issueToTask(a, i!.id)).rejects.toMatchObject({ type: "validation" });
  });

  it("remembers why a sync failed, without raw error text", async () => {
    const lone = (await github.listRepositories(a)).find((r) => r.fullName === "ana/lone")!;
    client.fail = new GitHubRepoGone("gone");
    await expect(data.sync(a, lone.id)).rejects.toMatchObject({ type: "conflict" });
    expect((await github.listRepositories(a)).find((r) => r.id === lone.id)!.syncError).toMatch(/no longer exists/);
    client.fail = new GitHubTokenRejected("401 token gho_secret");
    const err = await data.sync(a, lone.id).catch((e) => e);
    expect(err).toMatchObject({ type: "conflict" });
    client.fail = new Error("ECONNRESET gho_secret");
    const err2 = await data.sync(a, lone.id).catch((e) => e);
    expect(err2).toMatchObject({ type: "upstream" });
    const stored = (await github.listRepositories(a)).find((r) => r.id === lone.id)!;
    expect(stored.syncError).toBe("GitHub could not be reached");
    expect(`${err.message}${err2.message}${stored.syncError}`).not.toContain("gho_secret");
    client.fail = null;
    await data.sync(a, lone.id);
    expect((await github.listRepositories(a)).find((r) => r.id === lone.id)!.syncError).toBeNull();
  });

  it("keeps what happens to a repository while GitHub is asked", async () => {
    const repo = (await github.listRepositories(a)).find((r) => r.fullName === "ana/lone")!;
    const list = client.listPullRequests.bind(client);
    const during = async (what: () => Promise<unknown>) => {
      client.listPullRequests = async (t, f, o) => (await what(), list(t, f, o));
      try {
        return await data.sync(a, repo.id).catch((e) => e);
      } finally {
        client.listPullRequests = list;
      }
    };
    const project = await projects.create(a, { name: "During" });
    await during(() => github.link(a, repo.id, project.id));
    expect((await github.listRepositories(a)).find((r) => r.id === repo.id)).toMatchObject({ projectId: project.id, syncError: null });
    expect(await during(() => github.unselect(a, repo.id))).toMatchObject({ type: "not_found" });
    expect((await github.listRepositories(a)).some((r) => r.id === repo.id)).toBe(false);
    await github.select(a, repo.connectionId, ["ana/lone"]);
  });

  it("applies a webhook for everyone who tracks the repository, and never with older data", async () => {
    const webhooks = new GitHubWebhookService(new SqlTrackedRepoRepository(db), new SqlGitHubDataRepository(db), clock, async (r) => r);
    const bConn = (await github.connect(b, { token: "t2", scopes: "repo" })).id;
    const [mine] = (await github.listRepositories(a)).filter((r) => r.fullName === "ana/site");
    const [theirs] = await github.select(b, bConn as never, ["ana/site"]);
    const githubId = (await client.getRepository("t", "ana/site"))!.id;

    expect(await webhooks.apply({ kind: "pull_request", githubRepoId: "nobody", pull: pr(77) })).toBe(0);
    now = day(15);
    expect(await webhooks.apply({ kind: "pull_request", githubRepoId: githubId, pull: pr(40, { state: "merged", mergedAt: day(14), updatedAt: day(14) }) })).toBe(2);
    expect((await data.pullRequests(a, { repositoryId: mine!.id })).find((p) => p.number === 40)).toMatchObject({ state: "merged" });
    expect((await data.pullRequests(b, { repositoryId: theirs!.id })).find((p) => p.number === 40)).toMatchObject({ state: "merged" });

    // a delivery that arrives late carries older data and changes nothing
    await webhooks.apply({ kind: "pull_request", githubRepoId: githubId, pull: pr(40, { state: "open", title: "stale", updatedAt: day(13) }) });
    await webhooks.apply({ kind: "issue", githubRepoId: githubId, issue: issue(41, { updatedAt: day(14), title: "fresh" }) });
    await webhooks.apply({ kind: "issue", githubRepoId: githubId, issue: issue(41, { updatedAt: day(12), title: "stale" }) });
    expect((await data.pullRequests(a, { repositoryId: mine!.id })).find((p) => p.number === 40)).toMatchObject({ state: "merged", title: "PR 40" });
    expect((await data.issues(a, { repositoryId: mine!.id })).find((i) => i.number === 41)?.title).toBe("fresh");
    expect((await github.listRepositories(a)).find((r) => r.id === mine!.id)!.webhookAt).toEqual(now);

    // renamed on GitHub: both people follow
    const renamed = { ...(await client.getRepository("t", "ana/site"))!, fullName: "ana/web", name: "web", private: true };
    await webhooks.apply({ kind: "repository", action: "renamed", repo: renamed });
    await webhooks.apply({ kind: "repository", action: "created", repo: { ...renamed, fullName: "ana/ignored", name: "ignored" } });
    expect((await github.listRepositories(b)).find((r) => r.id === theirs!.id)).toMatchObject({ fullName: "ana/web", private: true });
    await github.unselect(b, theirs!.id);
    expect(await webhooks.apply({ kind: "issue", githubRepoId: githubId, issue: issue(42) })).toBe(1);
  });

  it("stops telling a person about a private repository they can no longer see", async () => {
    const webhooks = new GitHubWebhookService(new SqlTrackedRepoRepository(db), new SqlGitHubDataRepository(db), clock, (r) => data.stillVisible(r));
    const token = (await github.connect(b, { token: "t2", scopes: "repo" })).id;
    const [secret] = await github.select(b, token as never, ["ana/secret"]);
    const githubId = secret!.githubId;
    const original = client.getRepository.bind(client);
    let visible = true;
    let asked = 0;
    client.getRepository = async (t, full) => (asked++, visible ? { ...(await original(t, full)), private: true } : (null as never));
    const send = (number: number) => webhooks.apply({ kind: "pull_request", githubRepoId: githubId, private: true, pull: pr(number, { updatedAt: now }) });
    try {
      // It was public so far; being private now means asking again.
      expect(await send(1)).toBe(1);
      expect(asked).toBe(1);
      expect(await send(2)).toBe(1); // the answer counts for a while
      expect(asked).toBe(1);
      visible = false;
      now = new Date(now.getTime() + 7 * 3600_000);
      expect(await send(3)).toBe(0);
      expect(await send(4)).toBe(0);
      expect(asked).toBe(2);
      expect((await data.pullRequests(b, { repositoryId: secret!.id })).map((p) => p.number).sort()).toEqual([1, 2]);
      expect((await github.listRepositories(b)).find((r) => r.id === secret!.id)!.syncError).toMatch(/lost access/);
      visible = true;
      client.fail = null;
      await data.sync(b, secret!.id); // access is back
      expect(await send(5)).toBe(1);
      // A refresh that GitHub refuses says the same.
      client.fail = new GitHubRepoGone("gone");
      await expect(data.sync(b, secret!.id)).rejects.toThrow(/lost access/);
      expect(await send(6)).toBe(0);
    } finally {
      client.fail = null;
      client.getRepository = original;
      await github.disconnect(b, token as never);
    }
  });

  it("deletes the copied data with the repository", async () => {
    const lone = (await github.listRepositories(a)).find((r) => r.fullName === "ana/lone")!;
    await github.unselect(a, lone.id);
    expect(await data.issues(a, { repositoryId: lone.id })).toEqual([]);
    expect(await db.kysely.selectFrom("github_issues").selectAll().where("repository_id", "=", lone.id).execute()).toEqual([]);
    await github.disconnect(a, connectionId as never);
    expect(await db.kysely.selectFrom("github_pull_requests").select("id").execute()).toEqual([]);
  });
});
