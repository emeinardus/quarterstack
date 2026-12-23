import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AesGcmCrypto,
  DomainError,
  GitHubService,
  GitHubTokenRejected,
  ProjectService,
  ulid,
  type GitHubClient,
  type RemoteRepo,
  type User,
  type UserId,
} from "@quarterstack/core";
import { createDb, migrateToLatest, SqlGitHubConnectionRepository, SqlProjectRepository, SqlTrackedRepoRepository, SqlUserRepository, type Db, SqlAreaRepository } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

const repo = (full: string, extra: Partial<RemoteRepo> = {}): RemoteRepo => {
  const [owner, name] = full.split("/") as [string, string];
  return { id: String(full.length * 1000 + name.length), fullName: full, owner, ownerType: "User", name, private: false, archived: false, defaultBranch: "main", description: null, ...extra };
};

/** Knows two accounts; a token that is not in the list is rejected like GitHub does. */
class FakeClient implements GitHubClient {
  calls: string[] = [];
  accounts: Record<string, { id: string; login: string; repos: RemoteRepo[] }> = {
    "tok-ana": { id: "1", login: "ana", repos: [repo("ana/site", { private: true }), repo("acme/api", { ownerType: "Organization" })] },
    "tok-ana-2": { id: "1", login: "ana", repos: [repo("ana/site", { private: true })] },
  };
  private account(token: string) {
    this.calls.push(token);
    const a = this.accounts[token];
    if (!a) throw new GitHubTokenRejected("bad credentials");
    return a;
  }
  async viewer(token: string) {
    const a = this.account(token);
    return { id: a.id, login: a.login, name: null };
  }
  async listRepositories(token: string) {
    return { items: this.account(token).repos, truncated: false };
  }
  async listPullRequests() {
    return { items: [], truncated: false };
  }
  async listIssues() {
    return { items: [], truncated: false };
  }
  async getRepository(token: string, fullName: string) {
    return this.account(token).repos.find((r) => r.fullName === fullName) ?? null;
  }
}

describe.each(dialects)("GitHub connections and repositories on %s", (_name, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  let svc: GitHubService;
  let projects: ProjectService;
  let client: FakeClient;
  let now = new Date("2026-12-21T10:00:00Z");
  const clock = { now: () => now };
  const crypto = new AesGcmCrypto(Buffer.alloc(32, 7).toString("base64"));

  async function user(): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `gh-${ulid()}@example.org`, name: "x", role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    a = await user();
    b = await user();
    client = new FakeClient();
    const projectRepo = new SqlProjectRepository(db);
    projects = new ProjectService(projectRepo, clock, new SqlAreaRepository(db));
    svc = new GitHubService(new SqlGitHubConnectionRepository(db), new SqlTrackedRepoRepository(db), projectRepo, client, crypto, clock);
  });
  afterAll(async () => db.close());

  it("stores the token encrypted and never shows it", async () => {
    const info = await svc.connect(a, { token: "tok-ana", scopes: "repo" });
    expect(info).toMatchObject({ login: "ana", scopes: "repo", expired: false });
    expect(JSON.stringify(info)).not.toContain("tok-ana");
    const row = await db.kysely.selectFrom("github_connections").selectAll().where("id", "=", info.id).executeTakeFirstOrThrow();
    expect(JSON.stringify(row)).not.toContain("tok-ana");
    expect(crypto.decrypt({ ciphertext: row.token_ciphertext, nonce: row.token_nonce, keyVersion: row.key_version })).toBe("tok-ana");
  });

  it("refuses a token GitHub does not accept and saves nothing", async () => {
    const before = (await svc.listConnections(b)).length;
    await expect(svc.connect(b, { token: "nope", scopes: "repo" })).rejects.toMatchObject({ type: "conflict" });
    expect((await svc.listConnections(b)).length).toBe(before);
  });

  it("connecting the same account again replaces the token instead of adding a second connection", async () => {
    const [first] = await svc.listConnections(a);
    const again = await svc.connect(a, { token: "tok-ana-2", scopes: "repo" });
    expect(again.id).toBe(first!.id);
    expect(await svc.listConnections(a)).toHaveLength(1);
  });

  it("lists available repositories and marks selected ones", async () => {
    await svc.connect(a, { token: "tok-ana", scopes: "repo" });
    const [c] = await svc.listConnections(a);
    const before = await svc.available(a, c!.id);
    expect(before.items.map((r) => [r.fullName, r.trackedId])).toEqual([["ana/site", null], ["acme/api", null]]);
    const [site] = await svc.select(a, c!.id, ["ana/site"]);
    expect(site).toMatchObject({ fullName: "ana/site", private: true, defaultBranch: "main", projectId: null });
    const after = await svc.available(a, c!.id);
    expect(after.items.find((r) => r.fullName === "ana/site")?.trackedId).toBe(site!.id);
  });

  it("selecting is idempotent and validates names against GitHub", async () => {
    const [c] = await svc.listConnections(a);
    const again = await svc.select(a, c!.id, ["ana/site", "acme/api"]);
    expect(again).toHaveLength(2);
    expect(await svc.listRepositories(a)).toHaveLength(2);
    await expect(svc.select(a, c!.id, ["ana/missing"])).rejects.toMatchObject({ type: "validation" });
    await expect(svc.select(a, c!.id, ["not a name"])).rejects.toMatchObject({ type: "validation" });
    await expect(svc.select(a, c!.id, [])).rejects.toMatchObject({ type: "validation" });
  });

  it("links a repository to a project and detaches it again; deleting the project detaches it too", async () => {
    const [r] = await svc.listRepositories(a);
    const p = await projects.create(a, { name: "Website" });
    expect((await svc.link(a, r!.id, p.id)).projectId).toBe(p.id);
    expect((await svc.listRepositories(a, { projectId: p.id })).map((x) => x.id)).toEqual([r!.id]);
    await projects.delete(a, p.id);
    expect((await svc.listRepositories(a)).every((x) => x.projectId === null)).toBe(true);
    const q = await projects.create(b, { name: "Other" });
    await expect(svc.link(a, r!.id, q.id)).rejects.toMatchObject({ type: "validation" });
  });

  it("keeps people apart", async () => {
    const [c] = await svc.listConnections(a);
    const [r] = await svc.listRepositories(a);
    expect(await svc.listConnections(b)).toEqual([]);
    await expect(svc.available(b, c!.id)).rejects.toMatchObject({ type: "not_found" });
    await expect(svc.select(b, c!.id, ["ana/site"])).rejects.toMatchObject({ type: "not_found" });
    await expect(svc.unselect(b, r!.id)).rejects.toMatchObject({ type: "not_found" });
    await expect(svc.disconnect(b, c!.id)).rejects.toMatchObject({ type: "not_found" });
  });

  it("reports an expired token and refuses to use it", async () => {
    const info = await svc.connect(a, { token: "tok-ana", scopes: "", expiresInSeconds: 3600 });
    expect(info.expired).toBe(false);
    now = new Date("2026-12-21T12:00:00Z");
    expect((await svc.listConnections(a))[0]!.expired).toBe(true);
    await expect(svc.available(a, info.id)).rejects.toThrow(DomainError);
    now = new Date("2026-12-21T10:00:00Z");
  });

  it("turns a rejected stored token into a conflict and other failures into 502", async () => {
    const [c] = await svc.listConnections(a);
    const saved = client.accounts["tok-ana"]!;
    delete client.accounts["tok-ana"];
    await expect(svc.available(a, c!.id)).rejects.toMatchObject({ type: "conflict" });
    client.accounts["tok-ana"] = saved;
    const original = client.listRepositories.bind(client);
    client.listRepositories = async () => { throw new Error("socket hang up with secret-detail"); };
    const err = await svc.available(a, c!.id).catch((e) => e);
    expect(err).toMatchObject({ type: "upstream" });
    expect(err.message).not.toContain("secret-detail");
    client.listRepositories = original;
  });

  it("disconnecting removes the connection and its repositories", async () => {
    const [c] = await svc.listConnections(a);
    await svc.disconnect(a, c!.id);
    expect(await svc.listConnections(a)).toEqual([]);
    expect(await svc.listRepositories(a)).toEqual([]);
  });
});

describe("repository names", () => {
  it("never lets dot segments through", async () => {
    const db = createDb("sqlite::memory:");
    await migrateToLatest(db);
    const projectRepo = new SqlProjectRepository(db);
    const svc = new GitHubService(new SqlGitHubConnectionRepository(db), new SqlTrackedRepoRepository(db), projectRepo, new FakeClient(), new AesGcmCrypto(Buffer.alloc(32, 7).toString("base64")), { now: () => new Date() });
    const u: User = { id: ulid() as UserId, email: "dots@example.org", name: "x", role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    const c = await svc.connect(u.id, { token: "tok-ana", scopes: "repo" });
    for (const bad of ["../x", "a/..", "./x", "a/.", "a/b/c", "/a", "a/"]) {
      await expect(svc.select(u.id, c.id, [bad])).rejects.toMatchObject({ type: "validation" });
    }
    await db.close();
  });
});
