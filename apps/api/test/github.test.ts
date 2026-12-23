import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";
import { createDb, migrateToLatest, type Db } from "@quarterstack/db";
import { GitHubTokenRejected, type GitHubClient, type PasswordHasher, type RemoteIssue, type RemotePullRequest, type RemoteRepo } from "@quarterstack/core";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";
import { GitHubOAuth } from "../src/github/oauth";
import { agent } from "./helpers";

const fakeHasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };
const TOKEN = "gho_super_secret_token";

const repo = (fullName: string, priv = false): RemoteRepo => {
  const [owner, name] = fullName.split("/") as [string, string];
  return { id: String(fullName.length), fullName, owner, ownerType: "User", name, private: priv, archived: false, defaultBranch: "main", description: null };
};

class FakeGitHub implements GitHubClient {
  repos = [repo("ana/site", true), repo("ana/api")];
  async viewer(token: string) {
    if (token !== TOKEN) throw new GitHubTokenRejected("no");
    return { id: "42", login: "ana", name: "Ana" };
  }
  async listRepositories() {
    return { items: this.repos, truncated: false };
  }
  pulls: RemotePullRequest[] = [];
  issues: RemoteIssue[] = [];
  async listPullRequests() {
    return { items: this.pulls, truncated: false };
  }
  async listIssues() {
    return { items: this.issues, truncated: false };
  }
  async getRepository(_t: string, fullName: string) {
    return this.repos.find((r) => r.fullName === fullName) ?? null;
  }
}

/** The real OAuth class with a pretend GitHub behind it. */
function fakeOAuth(web = "https://github.com", scopes = "repo") {
  const seen: { url: string; body: Record<string, string> }[] = [];
  const http = (async (url: string, init: { body: string }) => {
    seen.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ access_token: TOKEN, scope: scopes, token_type: "bearer" }), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { oauth: new GitHubOAuth("client-1", "secret-1", scopes, { web, api: "https://api.github.com" }, http), seen };
}

let app: INestApplication | null = null;
let db: Db | null = null;
afterEach(async () => {
  await app?.close();
});

async function build(env: Record<string, string> = {}, opts: { oauth?: GitHubOAuth | null; github?: GitHubClient } = {}) {
  db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({
    QS_PUBLIC_URL: "http://localhost:8080",
    DATABASE_URL: "sqlite::memory:",
    SIGNUP_MODE: "open",
    ...generateInstanceSecrets(),
    ...env,
  });
  app = await createApp({
    runtime: { mode: "ready", config, db, envFile: "none", webDir: null },
    logger: createLogger("silent" as "info"),
    hasher: fakeHasher,
    githubClient: opts.github ?? new FakeGitHub(),
    githubOAuth: opts.oauth === null ? undefined : opts.oauth,
  });
  await app.init();
  return app;
}

/** Runs the whole browser flow and returns the address the web app is sent back to. */
async function connectAccount(a: ReturnType<typeof agent>) {
  const start = await a.get("/api/v1/github/connect").expect(302);
  const auth = new URL(start.headers.location!);
  const back = await a.a.get(`/api/v1/auth/github/callback?code=abc&state=${auth.searchParams.get("state")}`).expect(302);
  return { auth, back: new URL(back.headers.location!) };
}

const ENV = { GITHUB_CLIENT_ID: "client-1", GITHUB_CLIENT_SECRET: "secret-1" };

describe("GitHub connection", () => {
  it("is off until the instance has an OAuth app", async () => {
    const a = agent(await build());
    await a.register("ana@example.org");
    const status = (await a.get("/api/v1/github").expect(200)).body;
    expect(status).toMatchObject({ configured: false, connections: [] });
    expect(status.setup.callbackUrl).toMatch(/\/api\/v1\/auth\/github\/callback$/);
    expect(status.setup.registerUrl).toBe("https://github.com/settings/applications/new");
    const r = await a.get("/api/v1/github/connect");
    expect(r.status).toBe(409);
    expect(r.body.detail).toContain("GITHUB_CLIENT_ID");
  });

  it("needs a signed-in person", async () => {
    const a = agent(await build(ENV, { oauth: fakeOAuth().oauth }));
    await a.get("/api/v1/github").expect(401);
    await a.get("/api/v1/github/connect").expect(401);
  });

  it("sends the person to GitHub with the configured permissions and returns with a stored, encrypted token", async () => {
    const { oauth, seen } = fakeOAuth("https://github.com", "public_repo");
    const a = agent(await build({ ...ENV, GITHUB_SCOPES: "public_repo" }, { oauth }));
    await a.register("ana@example.org");
    const { auth, back } = await connectAccount(a);

    expect(auth.origin + auth.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(auth.searchParams.get("client_id")).toBe("client-1");
    expect(auth.searchParams.get("scope")).toBe("public_repo");
    expect(auth.searchParams.get("redirect_uri")).toBe("http://localhost:8080/api/v1/auth/github/callback");
    expect(back.origin + back.pathname).toBe("http://localhost:8080/github");
    expect(back.searchParams.get("github")).toBe("connected");
    expect(seen).toEqual([{ url: "https://github.com/login/oauth/access_token", body: expect.objectContaining({ client_id: "client-1", client_secret: "secret-1", code: "abc" }) }]);

    const status = (await a.get("/api/v1/github").expect(200)).body;
    expect(status.connections).toHaveLength(1);
    expect(status.connections[0]).toMatchObject({ login: "ana", scopes: "public_repo" });
    expect(JSON.stringify(status)).not.toContain(TOKEN);

    const rows = await db!.kysely.selectFrom("github_connections").selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(TOKEN);
  });

  it("keeps the refresh token of a GitHub App encrypted and offers to install the app", async () => {
    const http = (async () => new Response(JSON.stringify({ access_token: TOKEN, expires_in: 28_800, refresh_token: "ghr_refresh_secret" }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
    const oauth = new GitHubOAuth("client-1", "secret-1", null, undefined, http);
    const a = agent(await build({ ...ENV, GITHUB_AUTH_MODE: "app", GITHUB_APP_SLUG: "my-deck" }, { oauth }));
    await a.register("ana@example.org");
    const { auth } = await connectAccount(a);
    expect(auth.searchParams.get("scope")).toBeNull();
    const status = (await a.get("/api/v1/github").expect(200)).body;
    expect(status).toMatchObject({ mode: "app", installUrl: "https://github.com/apps/my-deck/installations/new" });
    const row = await db!.kysely.selectFrom("github_connections").selectAll().executeTakeFirstOrThrow();
    expect(row.refresh_ciphertext).toBeTruthy();
    expect(JSON.stringify(row)).not.toContain("ghr_refresh_secret");
  });

  it("uses the configured GitHub address (GitHub Enterprise Server)", async () => {
    const { oauth } = fakeOAuth("https://git.example.org");
    const a = agent(await build({ ...ENV, GITHUB_URL: "https://git.example.org/", GITHUB_API_URL: "https://git.example.org/api/v3" }, { oauth }));
    await a.register("ana@example.org");
    const start = await a.get("/api/v1/github/connect").expect(302);
    expect(start.headers.location).toMatch(/^https:\/\/git\.example\.org\/login\/oauth\/authorize\?/);
  });

  it("rejects a wrong state and a missing flow without saving anything", async () => {
    const a = agent(await build(ENV, { oauth: fakeOAuth().oauth }));
    await a.register("ana@example.org");
    await a.get("/api/v1/github/connect").expect(302);
    const bad = await a.a.get("/api/v1/auth/github/callback?code=abc&state=forged").expect(302);
    expect(new URL(bad.headers.location!).searchParams.get("github_error")).toMatch(/state/);

    const fresh = agent(await build(ENV, { oauth: fakeOAuth().oauth }));
    const noFlow = await fresh.a.get("/api/v1/auth/github/callback?code=abc&state=x").expect(302);
    expect(new URL(noFlow.headers.location!).searchParams.get("github")).toBeNull();
    expect(await db!.kysely.selectFrom("github_connections").selectAll().execute()).toEqual([]);
  });

  it("lets only the allowed web origins be a return target", async () => {
    const a = agent(await build(ENV, { oauth: fakeOAuth().oauth }));
    await a.register("ana@example.org");
    const start = await a.get("/api/v1/github/connect?redirect=https://evil.example.com/steal").expect(302);
    const state = new URL(start.headers.location!).searchParams.get("state");
    const back = await a.a.get(`/api/v1/auth/github/callback?code=abc&state=${state}`).expect(302);
    expect(new URL(back.headers.location!).origin).toBe("http://localhost:8080");
  });

  it("makes projects out of repositories when asked, in an area", async () => {
    const a = agent(await build(ENV, { oauth: fakeOAuth().oauth }));
    await a.register("ana@example.org");
    await connectAccount(a);
    const [c] = (await a.get("/api/v1/github")).body.connections;
    const picked = (await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site", "ana/api"] }).expect(201)).body.items as { id: string }[];
    const area = (await a.post("/api/v1/areas", { name: "Club" })).body;
    const existing = (await a.post("/api/v1/projects", { name: "API", areaId: area.id })).body;
    const ids = picked.map((r) => r.id);
    const made = (await a.post("/api/v1/github/projects", { repositoryIds: ids, areaId: area.id }).expect(201)).body.items;
    expect(made.map((r: { projectId: string }) => r.projectId)).toContain(existing.id);
    const list = async () => (await a.get("/api/v1/projects")).body.items as { id: string; name: string; areaId: string }[];
    expect((await list()).map((p) => `${p.name} ${p.areaId === area.id}`).sort()).toEqual(["API true", "site true"]);
    await a.post("/api/v1/github/projects", { repositoryIds: ids, areaId: null }).expect(201); // both have one: nothing happens
    expect(await list()).toHaveLength(2);
    // Moved to no area and back.
    expect((await a.patch(`/api/v1/projects/${existing.id}`, { areaId: null }).expect(200)).body.areaId).toBeNull();
    const b = agent(app!);
    await b.register("bo@example.org");
    await b.post("/api/v1/github/projects", { repositoryIds: ids }).expect(404);
    await a.post("/api/v1/github/projects", { repositoryIds: [] }).expect(422);
  });

  it("selects repositories, links them to a project and keeps people apart", async () => {
    const a = agent(await build(ENV, { oauth: fakeOAuth().oauth }));
    await a.register("ana@example.org");
    await connectAccount(a);
    const [c] = (await a.get("/api/v1/github")).body.connections;

    const avail = (await a.get(`/api/v1/github/connections/${c.id}/available`).expect(200)).body;
    expect(avail.items.map((r: { fullName: string }) => r.fullName)).toEqual(["ana/site", "ana/api"]);

    await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site"] }, false).expect(403);
    const picked = (await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site"] }).expect(201)).body.items;
    expect(picked).toHaveLength(1);
    await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/ghost"] }).expect(422);

    const project = (await a.post("/api/v1/projects", { name: "Website" })).body;
    const linked = (await a.patch(`/api/v1/github/repositories/${picked[0].id}`, { projectId: project.id }).expect(200)).body;
    expect(linked.projectId).toBe(project.id);
    expect((await a.get(`/api/v1/github/repositories?project=${project.id}`)).body.items).toHaveLength(1);

    const b = agent(app!);
    await b.register("bo@example.org");
    expect((await b.get("/api/v1/github")).body.connections).toEqual([]);
    await b.get(`/api/v1/github/connections/${c.id}/available`).expect(404);
    await b.del(`/api/v1/github/repositories/${picked[0].id}`).expect(404);

    await a.del(`/api/v1/github/repositories/${picked[0].id}`).expect(204);
    await a.del(`/api/v1/github/connections/${c.id}`).expect(204);
    expect((await a.get("/api/v1/github")).body.connections).toEqual([]);
  });

  it("answers 409 when GitHub rejects the stored token", async () => {
    const github = new FakeGitHub();
    const a = agent(await build(ENV, { oauth: fakeOAuth().oauth, github }));
    await a.register("ana@example.org");
    await connectAccount(a);
    const [c] = (await a.get("/api/v1/github")).body.connections;
    github.listRepositories = async () => {
      throw new GitHubTokenRejected("revoked");
    };
    const r = await a.get(`/api/v1/github/connections/${c.id}/available`);
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.body)).not.toContain(TOKEN);
  });

  it("syncs pull requests and issues, lists them and turns an issue into a task", async () => {
    const github = new FakeGitHub();
    const day = (d: number) => new Date(Date.UTC(2026, 11, d));
    github.pulls = [{ number: 4, title: "Fix header", author: "ana", state: "open", draft: true, headRef: "fix", baseRef: "main", headSha: "s1", url: "https://github.com/ana/site/pull/4", assignees: [], labels: ["ui"], createdAt: day(1), updatedAt: day(2), closedAt: null, mergedAt: null }];
    github.issues = [{ number: 8, title: "Footer broken", author: "bo", state: "open", url: "https://github.com/ana/site/issues/8", assignees: [], labels: ["bug"], createdAt: day(1), updatedAt: day(2), closedAt: null }];
    const a = agent(await build(ENV, { oauth: fakeOAuth().oauth, github }));
    await a.register("ana@example.org");
    await connectAccount(a);
    const [c] = (await a.get("/api/v1/github")).body.connections;
    const [site] = (await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site"] }).expect(201)).body.items;
    expect(site).toMatchObject({ syncedAt: null, syncError: null });

    const done = (await a.post(`/api/v1/github/repositories/${site.id}/sync`, {}).expect(201)).body;
    expect(done).toMatchObject({ fullName: "ana/site", pullRequests: 1, issues: 1, truncated: false });
    expect((await a.get("/api/v1/github/repositories")).body.items[0].syncedAt).not.toBeNull();

    const prs = (await a.get("/api/v1/github/pull-requests?state=open,bogus").expect(200)).body.items;
    expect(prs).toHaveLength(1);
    expect(prs[0]).toMatchObject({ number: 4, draft: true, labels: ["ui"], repoFullName: "ana/site" });
    expect((await a.get("/api/v1/github/pull-requests?state=merged")).body.items).toEqual([]);
    const issues = (await a.get(`/api/v1/github/issues?repo=${site.id}`)).body.items;
    expect(issues).toHaveLength(1);

    await a.post(`/api/v1/github/issues/${issues[0].id}/task`, {}).expect(422);
    const project = (await a.post("/api/v1/projects", { name: "Website" })).body;
    await a.patch(`/api/v1/github/repositories/${site.id}`, { projectId: project.id }).expect(200);
    const first = await a.post(`/api/v1/github/issues/${issues[0].id}/task`, {}).expect(201);
    expect(first.body).toMatchObject({ created: true, task: { title: "Footer broken", projectId: project.id, githubIssueId: "ana/site#8" } });
    const again = await a.post(`/api/v1/github/issues/${issues[0].id}/task`, {}).expect(200);
    expect(again.body).toMatchObject({ created: false, task: { id: first.body.task.id } });

    const b = agent(app!);
    await b.register("bo@example.org");
    expect((await b.get("/api/v1/github/pull-requests")).body.items).toEqual([]);
    await b.post(`/api/v1/github/repositories/${site.id}/sync`, {}).expect(404);
    await b.post(`/api/v1/github/issues/${issues[0].id}/task`, {}).expect(404);
  });

  it("shows a sync failure as a problem and remembers it on the repository", async () => {
    const github = new FakeGitHub();
    const a = agent(await build(ENV, { oauth: fakeOAuth().oauth, github }));
    await a.register("ana@example.org");
    await connectAccount(a);
    const [c] = (await a.get("/api/v1/github")).body.connections;
    const [site] = (await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site"] }).expect(201)).body.items;
    github.listPullRequests = async () => {
      throw new Error(`boom ${TOKEN}`);
    };
    const r = await a.post(`/api/v1/github/repositories/${site.id}/sync`, {});
    expect(r.status).toBe(502);
    expect(JSON.stringify(r.body)).not.toContain(TOKEN);
    expect((await a.get("/api/v1/github/repositories")).body.items[0].syncError).toBe("GitHub could not be reached");
  });
});
