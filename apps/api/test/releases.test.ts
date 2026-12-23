import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";
import { createDb, migrateToLatest, type Db } from "@quarterstack/db";
import {
  GitHubTagTaken,
  GitHubWriteRefused,
  type GitHubClient,
  type NewRelease,
  type PasswordHasher,
  type ReleaseClient,
  type RemoteCommit,
  type RemoteRelease,
  type RemoteRepo,
} from "@quarterstack/core";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";
import { GitHubOAuth } from "../src/github/oauth";
import { agent } from "./helpers";

const fakeHasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };
const TOKEN = "gho_release_secret_token";

const repo = (fullName: string, extra: Partial<RemoteRepo> = {}): RemoteRepo => {
  const [owner, name] = fullName.split("/") as [string, string];
  return { id: String(fullName.length), fullName, owner, ownerType: "User", name, private: false, archived: false, defaultBranch: "main", description: null, ...extra };
};

class FakeGitHub implements GitHubClient {
  repos = [repo("ana/site"), repo("ana/old", { archived: true })];
  async viewer() {
    return { id: "42", login: "ana", name: "Ana" };
  }
  async listRepositories() {
    return { items: this.repos, truncated: false };
  }
  async listPullRequests() {
    return { items: [], truncated: false };
  }
  async listIssues() {
    return { items: [], truncated: false };
  }
  async getRepository(_t: string, fullName: string) {
    return this.repos.find((r) => r.fullName === fullName) ?? null;
  }
}

class FakeReleases implements ReleaseClient {
  releases: RemoteRelease[] = [];
  tags = new Set<string>();
  branches = new Set(["main", "next"]);
  commits: RemoteCommit[] = [];
  writeRefused = false;
  failing: Record<string, number> = {};
  calls: string[] = [];
  delay = 0;
  nextId = 100;
  seenTokens = new Set<string>();

  private seen(name: string, token: string) {
    this.calls.push(name);
    this.seenTokens.add(token);
  }
  async listReleases(token: string) {
    this.seen("list", token);
    if (this.failing.list) throw new Error("boom");
    return [...this.releases];
  }
  async commitsSince(token: string, _f: string, base: string | null) {
    this.seen("commits", token);
    if (base !== null && !this.tags.has(base)) return null;
    return { commits: this.commits, total: this.commits.length };
  }
  async tagExists(token: string, _f: string, tag: string) {
    this.seen("tag", token);
    return this.tags.has(tag);
  }
  async branchExists(token: string, _f: string, branch: string) {
    this.seen("branch", token);
    return this.branches.has(branch);
  }
  async generateNotes(token: string, _f: string, i: { tagName: string; previousTagName?: string }) {
    this.seen("notes", token);
    return { name: i.tagName, body: `## What's changed\n* since ${i.previousTagName ?? "the start"}` };
  }
  async createRelease(token: string, _f: string, input: NewRelease) {
    this.seen("create", token);
    if (this.writeRefused) throw new GitHubWriteRefused("no");
    if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
    if (this.tags.has(input.tagName)) throw new GitHubTagTaken("exists");
    const r: RemoteRelease = {
      id: String(this.nextId++),
      tagName: input.tagName,
      name: input.name,
      body: input.body,
      draft: input.draft,
      prerelease: input.prerelease,
      targetCommitish: input.targetCommitish,
      url: `https://github.com/ana/site/releases/tag/${input.tagName}`,
      createdAt: new Date(),
      publishedAt: input.draft ? null : new Date(),
    };
    this.releases.unshift(r);
    if (!input.draft) this.tags.add(input.tagName);
    return r;
  }
  async publishRelease(token: string, _f: string, id: string) {
    this.seen("publish", token);
    const r = this.releases.find((x) => x.id === id)!;
    r.draft = false;
    r.publishedAt = new Date();
    this.tags.add(r.tagName);
    return r;
  }
}

const rel = (id: string, tag: string, extra: Partial<RemoteRelease> = {}): RemoteRelease => ({
  id,
  tagName: tag,
  name: tag,
  body: "",
  draft: false,
  prerelease: false,
  targetCommitish: "main",
  url: `https://github.com/ana/site/releases/tag/${tag}`,
  createdAt: new Date("2026-01-01"),
  publishedAt: new Date("2026-01-01"),
  ...extra,
});
const commit = (sha: string, message: string): RemoteCommit => ({ sha: sha.padEnd(40, "0"), message });

let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
});

async function setup() {
  const db: Db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({
    QS_PUBLIC_URL: "http://localhost:8080",
    DATABASE_URL: "sqlite::memory:",
    SIGNUP_MODE: "open",
    GITHUB_CLIENT_ID: "client-1",
    GITHUB_CLIENT_SECRET: "secret-1",
    ...generateInstanceSecrets(),
  });
  const http = (async () => new Response(JSON.stringify({ access_token: TOKEN, scope: "repo", token_type: "bearer" }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
  const fake = new FakeReleases();
  app = await createApp({
    runtime: { mode: "ready", config, db, envFile: "none", webDir: null },
    logger: createLogger("silent" as "info"),
    hasher: fakeHasher,
    githubClient: new FakeGitHub(),
    releaseClient: fake,
    githubOAuth: new GitHubOAuth("client-1", "secret-1", "repo", { web: "https://github.com", api: "https://api.github.com" }, http),
  });
  await app.init();
  const a = agent(app);
  await a.register("ana@example.org");
  const start = await a.get("/api/v1/github/connect").expect(302);
  const state = new URL(start.headers.location!).searchParams.get("state");
  await a.a.get(`/api/v1/auth/github/callback?code=abc&state=${state}`).expect(302);
  const c = (await a.get("/api/v1/github").expect(200)).body.connections[0];
  const picked = (await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site", "ana/old"] }).expect(201)).body.items;
  const site = picked.find((r: { fullName: string }) => r.fullName === "ana/site");
  const old = picked.find((r: { fullName: string }) => r.fullName === "ana/old");
  return { app, a, fake, site: site.id as string, old: old.id as string, db };
}

describe("release status", () => {
  it("shows the latest release, drafts, commits since and a version suggestion", async () => {
    const { a, fake, site } = await setup();
    fake.releases = [rel("3", "v1.3.0-draft", { draft: true, publishedAt: null }), rel("2", "v1.2.0"), rel("1", "v1.1.0")];
    fake.tags = new Set(["v1.2.0", "v1.1.0"]);
    fake.commits = [commit("aaaaaaa", "feat(ui): new page\n\nmore"), commit("bbbbbbb", "fix: crash")];
    const s = (await a.get(`/api/v1/releases/repos/${site}`).expect(200)).body;
    expect(s).toMatchObject({ fullName: "ana/site", defaultBranch: "main", commitsSince: 2, commitsTruncated: false, error: null });
    expect(s.latest).toMatchObject({ tagName: "v1.2.0", draft: false });
    expect(s.drafts.map((d: { tagName: string }) => d.tagName)).toEqual(["v1.3.0-draft"]);
    expect(s.recent.map((d: { tagName: string }) => d.tagName)).toEqual(["v1.2.0", "v1.1.0"]);
    expect(s.commits).toEqual([
      { sha: "aaaaaaa", subject: "feat(ui): new page" },
      { sha: "bbbbbbb", subject: "fix: crash" },
    ]);
    expect(s.suggestion).toMatchObject({ version: "v1.3.0", bump: "minor" });
    expect(JSON.stringify(s)).not.toContain(TOKEN);
    expect([...fake.seenTokens]).toEqual([TOKEN]);
  });

  it("falls back to the latest commits when the tag of the last release is gone, and starts at v0.1.0 without releases", async () => {
    const { a, fake, site } = await setup();
    fake.commits = [commit("ccccccc", "feat: first")];
    expect((await a.get(`/api/v1/releases/repos/${site}`).expect(200)).body.suggestion).toMatchObject({ version: "v0.1.0", bump: "initial" });
    fake.releases = [rel("1", "v1.0.0")];
    const s = (await a.get(`/api/v1/releases/repos/${site}`).expect(200)).body;
    expect(s.commitsSince).toBe(1);
    expect(s.suggestion.version).toBe("v1.1.0");
  });

  it("says nothing to release when there are no new commits", async () => {
    const { a, fake, site } = await setup();
    fake.releases = [rel("1", "v1.0.0")];
    fake.tags = new Set(["v1.0.0"]);
    const s = (await a.get(`/api/v1/releases/repos/${site}`).expect(200)).body;
    expect(s).toMatchObject({ commitsSince: 0, suggestion: { version: null, reason: "no_commits" } });
  });

  it("lists the overview, reports one failing repository instead of failing all, and filters", async () => {
    const { a, fake, site } = await setup();
    fake.releases = [rel("1", "v1.0.0")];
    fake.tags = new Set(["v1.0.0"]);
    let o = (await a.get("/api/v1/releases/overview").expect(200)).body;
    expect(o.items.map((i: { fullName: string }) => i.fullName)).toEqual(["ana/site"]); // the archived repository is left out
    expect(o.truncated).toBe(false);
    o = (await a.get("/api/v1/releases/overview?pending=true").expect(200)).body;
    expect(o.items).toEqual([]);
    fake.commits = [commit("ddddddd", "fix: x")];
    o = (await a.get("/api/v1/releases/overview?pending=true&org=ANA").expect(200)).body;
    expect(o.items).toHaveLength(1);
    expect((await a.get("/api/v1/releases/overview?org=someone-else").expect(200)).body.items).toEqual([]);
    fake.failing.list = 1;
    o = (await a.get("/api/v1/releases/overview").expect(200)).body;
    expect(o.items[0]).toMatchObject({ fullName: "ana/site", error: expect.stringContaining("could not be reached") });
    await a.get(`/api/v1/releases/repos/${site}`).expect(502);
  });

  it("needs a signed-in person and hides other people's repositories", async () => {
    const { app, site } = await setup();
    const anon = agent(app);
    await anon.get("/api/v1/releases/overview").expect(401);
    await anon.get(`/api/v1/releases/repos/${site}`).expect(401);
    const bo = agent(app);
    await bo.register("bo@example.org");
    await bo.get(`/api/v1/releases/repos/${site}`).expect(404);
    await bo.post(`/api/v1/releases/repos/${site}`, { tagName: "v9.9.9" }).expect(404);
  });
});

describe("creating releases", () => {
  it("saves a draft on the default branch and publishes it later", async () => {
    const { a, fake, site } = await setup();
    const draft = (await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v1.0.0", body: "Notes" }).expect(201)).body;
    expect(draft).toMatchObject({ tagName: "v1.0.0", name: "v1.0.0", draft: true, targetCommitish: "main", body: "Notes" });
    expect(fake.tags.has("v1.0.0")).toBe(false);
    const pub = await a.post(`/api/v1/releases/repos/${site}/releases/${draft.id}/publish`, {}).set("idempotency-key", "publish-0001").expect(200);
    expect(pub.body).toMatchObject({ id: draft.id, draft: false });
    expect(fake.tags.has("v1.0.0")).toBe(true);
    // publishing again, with another key, is refused
    const again = await a.post(`/api/v1/releases/repos/${site}/releases/${draft.id}/publish`, {}).set("idempotency-key", "publish-0002").expect(409);
    expect(again.body.detail).toContain("already published");
  });

  it("publishes directly, only with an Idempotency-Key", async () => {
    const { a, fake, site } = await setup();
    const r = await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v2.0.0", draft: false, targetCommitish: "next", name: "Two", prerelease: true });
    expect(r.status).toBe(422);
    expect(r.body.errors?.[0]?.field ?? r.body.detail).toContain("Idempotency-Key");
    const ok = await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v2.0.0", draft: false, targetCommitish: "next", name: "Two", prerelease: true }).set("idempotency-key", "create-0001").expect(201);
    expect(ok.body).toMatchObject({ tagName: "v2.0.0", name: "Two", draft: false, prerelease: true, targetCommitish: "next" });
    expect(fake.tags.has("v2.0.0")).toBe(true);
  });

  it("answers a repeated request with the first answer and creates one release", async () => {
    const { a, fake, site } = await setup();
    const body = { tagName: "v3.0.0", draft: false };
    const first = await a.post(`/api/v1/releases/repos/${site}`, body).set("idempotency-key", "same-key-1").expect(201);
    const second = await a.post(`/api/v1/releases/repos/${site}`, body).set("idempotency-key", "same-key-1").expect(200);
    expect(second.headers["idempotent-replayed"]).toBe("true");
    expect(second.body).toEqual(first.body);
    expect(fake.releases).toHaveLength(1);
    expect(fake.calls.filter((c) => c === "create")).toHaveLength(1);
    // the key belongs to one request only
    const other = await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v3.0.1", draft: false }).set("idempotency-key", "same-key-1").expect(409);
    expect(other.body.detail).toContain("different request");
    // saving a draft and publishing it are two requests, also with the same tag
    await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v3.1.0", draft: true }).set("idempotency-key", "same-key-2").expect(201);
    await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v3.1.0", draft: false }).set("idempotency-key", "same-key-2").expect(409);
  });

  it("creates exactly one release for parallel requests", async () => {
    const { a, fake, site } = await setup();
    fake.delay = 30;
    const send = (key: string) => a.post(`/api/v1/releases/repos/${site}`, { tagName: "v4.0.0", draft: false }).set("idempotency-key", key);
    const results = await Promise.all([send("par-key-001"), send("par-key-001"), send("par-key-002"), send("par-key-003")]);
    const statuses = results.map((r) => r.status).sort();
    expect(fake.releases).toHaveLength(1);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.every((s) => [200, 201, 409].includes(s))).toBe(true);
    expect(fake.calls.filter((c) => c === "create")).toHaveLength(1);
  });

  it("frees the key when a request fails, so it can be repeated", async () => {
    const { a, fake, site } = await setup();
    fake.tags.add("v5.0.0");
    const body = { tagName: "v5.0.0", draft: false };
    await a.post(`/api/v1/releases/repos/${site}`, body).set("idempotency-key", "retry-key-1").expect(409);
    fake.tags.delete("v5.0.0");
    await a.post(`/api/v1/releases/repos/${site}`, body).set("idempotency-key", "retry-key-1").expect(201);
  });

  it("checks tag, branch and names before it writes", async () => {
    const { a, fake, site, old } = await setup();
    fake.tags.add("v1.0.0");
    fake.releases = [rel("9", "v1.1.0", { draft: true, publishedAt: null })];
    const t = await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v1.0.0" }).expect(409);
    expect(t.body.detail).toContain("already exists");
    const d = await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v1.1.0" }).expect(409);
    expect(d.body.detail).toContain("already exists");
    const b = await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v1.2.0", targetCommitish: "ghost" }).expect(422);
    expect(b.body.detail).toContain("does not exist");
    for (const tagName of ["", "a b", "../x", "-x", "x".repeat(101)]) await a.post(`/api/v1/releases/repos/${site}`, { tagName }).expect(422);
    await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v1.2.0", targetCommitish: "a..b" }).expect(422);
    await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v1.2.0", name: "x".repeat(301) }).expect(422);
    await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v1.2.0", draft: false }).set("idempotency-key", "short").expect(422);
    const archived = await a.post(`/api/v1/releases/repos/${old}`, { tagName: "v1.0.0" }).expect(409);
    expect(archived.body.detail).toContain("archived");
    expect(fake.calls).not.toContain("create");
  });

  it("refuses to publish when the tag appeared in the meantime, or when it is no draft", async () => {
    const { a, fake, site } = await setup();
    const draft = (await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v6.0.0" }).expect(201)).body;
    fake.tags.add("v6.0.0");
    const r = await a.post(`/api/v1/releases/repos/${site}/releases/${draft.id}/publish`, {}).set("idempotency-key", "publish-tag-1").expect(409);
    expect(r.body.detail).toContain("already exists");
    await a.post(`/api/v1/releases/repos/${site}/releases/999/publish`, {}).set("idempotency-key", "publish-tag-2").expect(404);
    await a.post(`/api/v1/releases/repos/${site}/releases/abc/publish`, {}).set("idempotency-key", "publish-tag-3").expect(422);
    await a.post(`/api/v1/releases/repos/${site}/releases/${draft.id}/publish`, {}).expect(422); // no key
  });

  it("explains a missing write permission", async () => {
    const { a, fake, site } = await setup();
    fake.writeRefused = true;
    const r = await a.post(`/api/v1/releases/repos/${site}`, { tagName: "v7.0.0" }).expect(403);
    expect(r.body.detail).toContain("write access");
    expect(JSON.stringify(r.body)).not.toContain(TOKEN);
  });

  it("makes notes from the previous release", async () => {
    const { a, fake, site } = await setup();
    fake.releases = [rel("1", "v1.0.0")];
    const n = (await a.post(`/api/v1/releases/repos/${site}/notes`, { tagName: "v1.1.0" }).expect(200)).body;
    expect(n).toEqual({ name: "v1.1.0", body: "## What's changed\n* since v1.0.0" });
    await a.post(`/api/v1/releases/repos/${site}/notes`, { tagName: "bad name" }).expect(422);
  });
});
