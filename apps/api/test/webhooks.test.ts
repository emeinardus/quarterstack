import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { configSchema, generateInstanceSecrets } from "@quarterdeck/config";
import { createDb, migrateToLatest } from "@quarterdeck/db";
import type { GitHubClient, PasswordHasher, RemoteRepo } from "@quarterdeck/core";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";
import { GitHubOAuth } from "../src/github/oauth";
import { parseWebhook, signatureMatches } from "../src/github/webhook-payload";
import { agent } from "./helpers";

const hasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };
const SECRET = "whsec_0123456789abcdef0123";
const TOKEN = "gho_tok";

const site: RemoteRepo = { id: "101", fullName: "ana/site", owner: "ana", ownerType: "User", name: "site", private: false, archived: false, defaultBranch: "main", description: null };
const github: GitHubClient = {
  viewer: async () => ({ id: "42", login: "ana", name: null }),
  listRepositories: async () => ({ items: [site], truncated: false }),
  getRepository: async (_t, full) => (full === "ana/site" ? site : null),
  listPullRequests: async () => ({ items: [], truncated: false }),
  listIssues: async () => ({ items: [], truncated: false }),
};
const oauth = new GitHubOAuth(
  "cid",
  "csec",
  "repo",
  { web: "https://github.com", api: "https://api.github.com" },
  (async () => new Response(JSON.stringify({ access_token: TOKEN, scope: "repo", token_type: "bearer" }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch,
);

const repoPayload = (extra: object = {}) => ({ id: 101, full_name: "ana/site", name: "site", private: false, archived: false, default_branch: "main", owner: { login: "ana", type: "User" }, ...extra });
const pullPayload = (n: number, extra: object = {}) => ({
  number: n, title: `PR ${n}`, state: "open", draft: false, html_url: `https://github.com/ana/site/pull/${n}`, user: { login: "bo" }, head: { ref: "feat", sha: "abc" }, base: { ref: "main" },
  assignees: [], labels: [{ name: "ui" }], created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-20T10:00:00Z", closed_at: null, merged_at: null, ...extra,
});
const issuePayload = (n: number, extra: object = {}) => ({
  number: n, title: `Issue ${n}`, state: "open", html_url: `https://github.com/ana/site/issues/${n}`, user: { login: "bo" }, assignees: [], labels: [{ name: "bug" }],
  created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-20T10:00:00Z", closed_at: null, ...extra,
});

let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
});

async function build(env: Record<string, string> = {}) {
  const db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({ QD_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: "sqlite::memory:", SIGNUP_MODE: "open", GITHUB_CLIENT_ID: "cid", GITHUB_CLIENT_SECRET: "csec", ...generateInstanceSecrets(), ...env });
  app = await createApp({ runtime: { mode: "ready", config, db, envFile: "none", webDir: null }, logger: createLogger("silent" as "info"), hasher, githubClient: github, githubOAuth: oauth });
  await app.init();
  return app;
}

/** Signed-in person who tracks ana/site. */
async function tracking(env: Record<string, string> = { GITHUB_WEBHOOK_SECRET: SECRET }, email = "ana@example.org") {
  const a = agent(await build(env));
  await a.register(email);
  const start = await a.get("/api/v1/github/connect").expect(302);
  const state = new URL(start.headers.location!).searchParams.get("state");
  await a.a.get(`/api/v1/auth/github/callback?code=abc&state=${state}`).expect(302);
  const [c] = (await a.get("/api/v1/github")).body.connections;
  const [repo] = (await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site"] }).expect(201)).body.items;
  return { a, repo };
}

const sign = (body: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
function deliver(event: string, payload: unknown, opts: { secret?: string; signature?: string | null; contentType?: string } = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  let r = request(app!.getHttpServer()).post("/api/v1/webhooks/github").set("x-github-event", event).set("content-type", opts.contentType ?? "application/json");
  if (opts.signature !== null) r = r.set("x-hub-signature-256", opts.signature ?? sign(body, opts.secret));
  return r.send(body);
}

describe("signature", () => {
  it("accepts only the exact bytes signed with the secret", () => {
    const body = Buffer.from('{"a":1}');
    const good = sign('{"a":1}');
    expect(signatureMatches(SECRET, body, good)).toBe(true);
    expect(signatureMatches(SECRET, Buffer.from('{"a":2}'), good)).toBe(false);
    expect(signatureMatches("other-secret-other-secret", body, good)).toBe(false);
    expect(signatureMatches(SECRET, body, undefined)).toBe(false);
    expect(signatureMatches(SECRET, body, "sha1=abc")).toBe(false);
    expect(signatureMatches(SECRET, body, "sha256=short")).toBe(false);
  });
});

describe("payloads", () => {
  it("reduces events to Quarterdeck's shapes and ignores the rest", () => {
    expect(parseWebhook("ping", {})).toEqual({ type: "ping" });
    expect(parseWebhook("push", {})).toEqual({ type: "ignored", event: "push" });
    const pr = parseWebhook("pull_request", { action: "opened", repository: repoPayload(), pull_request: pullPayload(4, { merged_at: "2026-12-21T10:00:00Z", state: "closed" }) });
    expect(pr).toMatchObject({ type: "change", change: { kind: "pull_request", githubRepoId: "101", pull: { number: 4, state: "merged", labels: ["ui"], author: "bo" } } });
    expect(parseWebhook("issues", { repository: repoPayload(), issue: issuePayload(7) })).toMatchObject({ type: "change", change: { kind: "issue", issue: { number: 7, state: "open" } } });
    expect(parseWebhook("issues", { repository: repoPayload(), issue: issuePayload(8, { pull_request: {} }) })).toEqual({ type: "ignored", event: "issues" });
    expect(parseWebhook("repository", { action: "renamed", repository: repoPayload({ full_name: "ana/web", name: "web" }) })).toMatchObject({ change: { kind: "repository", action: "renamed", repo: { fullName: "ana/web" } } });
    expect(() => parseWebhook("pull_request", { repository: repoPayload() })).toThrow();
  });
});

describe("webhook endpoint", () => {
  it("is off without GITHUB_WEBHOOK_SECRET", async () => {
    const { a } = await tracking({ GITHUB_WEBHOOK_SECRET: undefined as never });
    expect((await a.get("/api/v1/github")).body.webhook).toEqual({ enabled: false, url: "http://localhost:8080/api/v1/webhooks/github" });
    const r = await deliver("ping", {}, { signature: sign("{}") });
    expect(r.status).toBe(404);
    expect(r.body.detail).toContain("GITHUB_WEBHOOK_SECRET");
  });

  it("tells the web app where to point GitHub, never the secret", async () => {
    const { a } = await tracking();
    const status = (await a.get("/api/v1/github")).body;
    expect(status.webhook).toEqual({ enabled: true, url: "http://localhost:8080/api/v1/webhooks/github" });
    expect(JSON.stringify(status)).not.toContain(SECRET);
  });

  it("refuses a missing, wrong or foreign signature", async () => {
    await tracking();
    expect((await deliver("ping", {}, { signature: null })).status).toBe(401);
    expect((await deliver("ping", {}, { signature: "sha256=" + "0".repeat(64) })).status).toBe(401);
    expect((await deliver("ping", {}, { secret: "another-secret-another-secret" })).status).toBe(401);
    // a valid signature of a different body
    expect((await deliver("pull_request", { x: 1 }, { signature: sign("{}") })).status).toBe(401);
  });

  it("answers a ping and ignores events it does not use", async () => {
    await tracking();
    expect((await deliver("ping", { zen: "hi" })).body).toEqual({ event: "ping", ok: true });
    expect((await deliver("push", { ref: "main" })).body).toEqual({ event: "push", ignored: true });
  });

  it("rejects payloads that are not shaped as documented", async () => {
    await tracking();
    expect((await deliver("pull_request", { repository: repoPayload() })).status).toBe(422);
    expect((await deliver("issues", "not json", { contentType: "text/plain" })).status).toBe(422);
  });

  it("keeps pull requests and issues current and remembers when the last webhook came", async () => {
    const { a, repo } = await tracking();
    expect((await a.get("/api/v1/github/repositories")).body.items[0].webhookAt).toBeNull();

    const opened = await deliver("pull_request", { action: "opened", repository: repoPayload(), pull_request: pullPayload(4) });
    expect(opened.status).toBe(200);
    expect(opened.body).toEqual({ event: "pull_request", matched: 1 });
    await deliver("issues", { action: "opened", repository: repoPayload(), issue: issuePayload(9) }).expect(200);

    let prs = (await a.get("/api/v1/github/pull-requests")).body.items;
    expect(prs).toHaveLength(1);
    expect(prs[0]).toMatchObject({ number: 4, state: "open", repoFullName: "ana/site", labels: ["ui"] });
    expect((await a.get("/api/v1/github/issues")).body.items[0]).toMatchObject({ number: 9, title: "Issue 9" });
    expect((await a.get("/api/v1/github/repositories")).body.items[0].webhookAt).not.toBeNull();

    // newer state replaces, an older delivery arriving late does not
    await deliver("pull_request", { action: "closed", repository: repoPayload(), pull_request: pullPayload(4, { state: "closed", merged_at: "2026-12-21T09:00:00Z", updated_at: "2026-12-21T09:00:00Z" }) }).expect(200);
    await deliver("pull_request", { action: "labeled", repository: repoPayload(), pull_request: pullPayload(4, { labels: [{ name: "late" }] }) }).expect(200);
    prs = (await a.get("/api/v1/github/pull-requests")).body.items;
    expect(prs).toHaveLength(1);
    expect(prs[0]).toMatchObject({ state: "merged", labels: ["ui"] });
    expect(repo.id).toBeTruthy();
  });

  it("follows a rename and notes a deletion on the repository", async () => {
    const { a } = await tracking();
    await deliver("repository", { action: "renamed", repository: repoPayload({ full_name: "ana/web", name: "web" }) }).expect(200);
    let r = (await a.get("/api/v1/github/repositories")).body.items[0];
    expect(r).toMatchObject({ fullName: "ana/web", name: "web", ownerLogin: "ana" });
    await deliver("repository", { action: "created", repository: repoPayload() }).expect(200);
    expect((await a.get("/api/v1/github/repositories")).body.items[0].fullName).toBe("ana/web");
    await deliver("repository", { action: "deleted", repository: repoPayload({ full_name: "ana/web", name: "web" }) }).expect(200);
    r = (await a.get("/api/v1/github/repositories")).body.items[0];
    expect(r.syncError).toBe("the repository was deleted on GitHub");
  });

  it("does nothing for repositories nobody tracks", async () => {
    await tracking();
    const r = await deliver("pull_request", { action: "opened", repository: repoPayload({ id: 999, full_name: "x/y", name: "y", owner: { login: "x" } }), pull_request: pullPayload(1) });
    expect(r.body).toEqual({ event: "pull_request", matched: 0 });
  });
});
