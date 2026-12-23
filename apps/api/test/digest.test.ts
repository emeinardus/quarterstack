import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";
import { createDb, migrateToLatest } from "@quarterstack/db";
import type { DigestService, GitHubClient, MailMessage, PasswordHasher, RemoteRepo } from "@quarterstack/core";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";
import { GitHubOAuth } from "../src/github/oauth";
import { DIGEST } from "../src/tokens";
import { agent, readyApp } from "./helpers";

const hasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };
const WH = "whsec_0123456789abcdef0123";
const CRON = "cron_secret_0123456789abcdef";
const site: RemoteRepo = { id: "101", fullName: "ana/site", owner: "ana", ownerType: "User", name: "site", private: false, archived: false, defaultBranch: "main", description: null };
const github: GitHubClient = {
  viewer: async () => ({ id: "42", login: "ana", name: null }),
  listRepositories: async () => ({ items: [site], truncated: false }),
  getRepository: async () => site,
  listPullRequests: async () => ({ items: [], truncated: false }),
  listIssues: async () => ({ items: [], truncated: false }),
};
const oauth = new GitHubOAuth("cid", "csec", "repo", { web: "https://github.com", api: "https://api.github.com" }, (async () => new Response(JSON.stringify({ access_token: "gho_t", scope: "repo", token_type: "bearer" }), { status: 200, headers: { "content-type": "application/json" } })) as unknown as typeof fetch);

let app: INestApplication | null = null;
const mailed: MailMessage[] = [];
afterEach(async () => {
  mailed.length = 0;
  await app?.close();
});

async function build(env: Record<string, string> = {}) {
  const db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({ QS_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: "sqlite::memory:", SIGNUP_MODE: "open", NOTIFICATION_LANGUAGE: "de", GITHUB_CLIENT_ID: "cid", GITHUB_CLIENT_SECRET: "csec", ...generateInstanceSecrets(), GITHUB_WEBHOOK_SECRET: WH, ...env });
  app = await createApp({ runtime: { mode: "ready", config, db, envFile: "none", webDir: null }, logger: createLogger("silent" as "info"), hasher, githubClient: github, githubOAuth: oauth, mailer: { send: async (m) => (mailed.push(m), { id: "1" }) } });
  await app.init();
  return app;
}
const service = () => app!.get<DigestService>(DIGEST, { strict: false });

async function person(email = "ana@example.org", env: Record<string, string> = {}) {
  const a = agent(await build(env));
  await a.register(email);
  return a;
}
async function tracking(a: ReturnType<typeof agent>) {
  const start = await a.get("/api/v1/github/connect").expect(302);
  const state = new URL(start.headers.location!).searchParams.get("state");
  await a.a.get(`/api/v1/auth/github/callback?code=abc&state=${state}`).expect(302);
  const [c] = (await a.get("/api/v1/github")).body.connections;
  await a.post("/api/v1/github/repositories", { connectionId: c.id, fullNames: ["ana/site"] }).expect(201);
}
function deliver(event: string, payload: object) {
  const body = JSON.stringify(payload);
  return request(app!.getHttpServer()).post("/api/v1/webhooks/github").set("x-github-event", event).set("content-type", "application/json").set("x-hub-signature-256", `sha256=${createHmac("sha256", WH).update(body).digest("hex")}`).send(body);
}
const repo = { id: 101, full_name: "ana/site", name: "site", private: false, archived: false, default_branch: "main", owner: { login: "ana", type: "User" } };
const pull = (n: number, extra: object = {}) => ({ number: n, title: `PR ${n}`, state: "open", draft: false, html_url: `https://github.com/ana/site/pull/${n}`, user: { login: "bo" }, head: { ref: "f", sha: "a" }, base: { ref: "main" }, assignees: [], labels: [], created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-20T10:00:00Z", closed_at: null, merged_at: null, ...extra });

// Monday 21 Dec 2026, 08:00 in Berlin.
const MONDAY = new Date("2026-12-21T07:00:00Z");
const day = (n: number) => new Date(MONDAY.getTime() + n * 86_400_000);
const on = { enabled: true, time: "07:30", timezone: "Europe/Berlin", weekdays: [1, 2, 3, 4, 5] };

async function withTasks(a: ReturnType<typeof agent>) {
  const p = (await a.post("/api/v1/projects", { name: "Site" }).expect(201)).body;
  await a.post("/api/v1/tasks", { projectId: p.id, title: "Impressum", dueDate: "2026-12-18" }).expect(201);
  await a.post("/api/v1/tasks", { projectId: p.id, title: "Logo", dueDate: "2026-12-21" }).expect(201);
  await a.post("/api/v1/tasks", { projectId: p.id, title: "Later", dueDate: "2026-12-30" }).expect(201);
  const done = (await a.post("/api/v1/tasks", { projectId: p.id, title: "Done one", dueDate: "2026-12-10" }).expect(201)).body;
  await a.patch(`/api/v1/tasks/${done.id}`, { status: "done" }).expect(200);
}

describe("digest settings", () => {
  it("start switched off, validate input and belong to one person", async () => {
    const a = await person();
    expect((await a.get("/api/v1/digest").expect(200)).body).toMatchObject({ enabled: false, time: "07:30", timezone: "UTC", weekdays: [1, 2, 3, 4, 5], scheduler: "internal", catchUpMinutes: 180 });
    expect((await a.put("/api/v1/digest", on).expect(200)).body).toMatchObject(on);
    for (const bad of [{ time: "7:30" }, { time: "25:00" }, { timezone: "Mars/Olympus" }, { weekdays: [] }, { weekdays: [0] }, { weekdays: [8] }, { weekdays: [1.5] }]) {
      await a.put("/api/v1/digest", { ...on, ...bad }).expect(422);
    }
    expect((await a.put("/api/v1/digest", { ...on, weekdays: [5, 1, 1] }).expect(200)).body.weekdays).toEqual([1, 5]);
    const b = agent(app!);
    await b.register("bo@example.org");
    expect((await b.get("/api/v1/digest")).body.enabled).toBe(false);
    await request(app!.getHttpServer()).get("/api/v1/digest").expect(401);
  });
});

describe("scheduler", () => {
  it("a serverless platform never claims to have one of its own", async () => {
    const at = async (config: Record<string, unknown>) => {
      const { app: a } = await readyApp("open", { platformOwnsEnv: true, config });
      const me = agent(a);
      await me.register("ana@example.org");
      const { scheduler } = (await me.get("/api/v1/digest").expect(200)).body;
      await a.close();
      return scheduler;
    };
    expect(await at({})).toBe("off");
    expect(await at({ CRON_SECRET: "c".repeat(24) })).toBe("external");
  });
});

describe("daily digest", () => {
  it("is built from tasks and GitHub data, once per day, at the person's local time", async () => {
    const a = await person();
    await tracking(a);
    await withTasks(a);
    await deliver("pull_request", { action: "opened", repository: repo, pull_request: pull(1, { assignees: [{ login: "ana" }] }) }).expect(200);
    await deliver("pull_request", { action: "opened", repository: repo, pull_request: pull(2) }).expect(200);
    await a.put("/api/v1/digest", on).expect(200);

    expect(await service().runDue(new Date("2026-12-21T06:00:00Z"))).toMatchObject({ checked: 1, due: 0, notified: 0 }); // 07:00 in Berlin
    expect(await service().runDue(MONDAY)).toEqual({ checked: 1, due: 1, notified: 1, empty: 0, failed: 0 });
    expect(await service().runDue(new Date(MONDAY.getTime() + 60_000))).toMatchObject({ due: 0, notified: 0 }); // same day

    const [d] = (await a.get("/api/v1/notifications")).body.items.filter((i: { category: string }) => i.category === "daily_digest");
    expect(d.title).toBe("Dein Tagesüberblick, 21.12.2026");
    expect(d.body).toBe("Überfällig (1)\n• Impressum (fällig 2026-12-18)\n\nHeute fällig (1)\n• Logo\n\nDir zugewiesen (1)\n• ana/site #1 PR 1\n\nOffene Pull Requests anderer (1)\n• ana/site #2 PR 2 (bo)");
    expect(d.link).toBe("http://localhost:8080");
    expect(mailed).toHaveLength(0); // e-mail is off until the person turns it on

    expect(await service().runDue(day(1))).toMatchObject({ notified: 1 }); // Tuesday
    expect(await service().runDue(day(5))).toMatchObject({ due: 0 }); // Saturday
    expect(await service().runDue(new Date("2026-12-22T10:00:00Z"))).toMatchObject({ due: 0 }); // 11:00 on Tuesday: late, but already sent
  });

  it("does not send a late digest after the catch-up window", async () => {
    const a = await person();
    await withTasks(a);
    await a.put("/api/v1/digest", on).expect(200);
    expect(await service().runDue(new Date("2026-12-21T10:30:00Z"))).toMatchObject({ due: 0, notified: 0 }); // 11:30 in Berlin
    expect(await service().runDue(new Date("2026-12-21T09:00:00Z"))).toMatchObject({ notified: 1 }); // 10:00: still inside
  });

  it("goes by e-mail when the person wants it, and not at all when both channels are off", async () => {
    const a = await person();
    await withTasks(a);
    await a.put("/api/v1/digest", on).expect(200);
    await a.patch("/api/v1/notifications/preferences", { category: "daily_digest", channel: "email", enabled: true }).expect(200);
    await service().runDue(MONDAY);
    expect(mailed).toHaveLength(1);
    expect(mailed[0]!.subject).toBe("Dein Tagesüberblick, 21.12.2026");
    expect(mailed[0]!.text).toContain("Überfällig (1)");
    expect(mailed[0]!.html).toContain("Überfällig (1)<br>• Impressum");

    await a.patch("/api/v1/notifications/preferences", { category: "daily_digest", channel: "email", enabled: false }).expect(200);
    await a.patch("/api/v1/notifications/preferences", { category: "daily_digest", channel: "app", enabled: false }).expect(200);
    await service().runDue(day(1));
    expect(mailed).toHaveLength(1);
    expect((await a.get("/api/v1/notifications")).body.items).toHaveLength(1);
  });

  it("stays quiet when there is nothing to report and keeps people apart", async () => {
    const a = await person();
    await a.put("/api/v1/digest", on).expect(200);
    const b = agent(app!);
    await b.register("bo@example.org");
    await withTasks(b);
    await b.put("/api/v1/digest", on).expect(200);
    expect(await service().runDue(MONDAY)).toEqual({ checked: 2, due: 2, notified: 1, empty: 1, failed: 0 });
    expect((await a.get("/api/v1/notifications")).body.items).toEqual([]);
    expect((await b.get("/api/v1/notifications")).body.items).toHaveLength(1);
    expect((await a.get("/api/v1/digest/preview").expect(200)).body).toEqual({ title: "", body: "", empty: true });
    expect((await b.get("/api/v1/digest/preview").expect(200)).body).toMatchObject({ empty: false, title: expect.stringContaining("Tagesüberblick") });
  });

  it("gives the claim back when building fails, so the next minute tries again", async () => {
    const a = await person();
    await withTasks(a);
    await a.put("/api/v1/digest", on).expect(200);
    const s = service() as unknown as { notifier: { notify: (...x: unknown[]) => Promise<void> } };
    const real = s.notifier.notify.bind(s.notifier);
    s.notifier.notify = async () => { throw new Error("db down"); };
    expect(await service().runDue(MONDAY)).toMatchObject({ failed: 1, notified: 0 });
    s.notifier.notify = real;
    expect(await service().runDue(new Date(MONDAY.getTime() + 60_000))).toMatchObject({ notified: 1, failed: 0 });
  });

  it("English instances get English text", async () => {
    const a = await person("ana@example.org", { NOTIFICATION_LANGUAGE: "en" });
    await withTasks(a);
    await a.put("/api/v1/digest", on).expect(200);
    await service().runDue(MONDAY);
    const [d] = (await a.get("/api/v1/notifications")).body.items;
    expect(d.title).toBe("Your daily digest, 2026-12-21");
    expect(d.body).toContain("Overdue (1)\n• Impressum (due 2026-12-18)");
  });
});

describe("cron endpoint", () => {
  it("is off without a secret", async () => {
    await build();
    await request(app!.getHttpServer()).post("/api/v1/internal/digest/run").expect(404);
    await request(app!.getHttpServer()).post("/api/v1/internal/digest/run").set("authorization", "Bearer x").expect(404);
  });

  it("needs the secret and then runs what is due", async () => {
    const a = await person("ana@example.org", { CRON_SECRET: CRON, SCHEDULER: "off" });
    expect((await a.get("/api/v1/digest")).body.scheduler).toBe("external");
    const run = () => request(app!.getHttpServer()).post("/api/v1/internal/digest/run");
    await request(app!.getHttpServer()).get("/api/v1/internal/digest/run").expect(401);
    await run().expect(401);
    await run().set("authorization", "Bearer wrong").expect(401);
    await run().set("authorization", `Bearer ${CRON.slice(0, -1)}`).expect(401);
    await run().set("authorization", CRON).expect(401);
    const r = await run().set("authorization", `Bearer ${CRON}`).expect(200);
    expect(r.body).toMatchObject({ checked: 0, notified: 0 });
    await request(app!.getHttpServer()).get("/api/v1/internal/digest/run").set("authorization", `Bearer ${CRON}`).expect(200);
  });

  it("reports that nothing triggers the digest when the scheduler is off and there is no secret", async () => {
    const a = await person("ana@example.org", { SCHEDULER: "off" });
    expect((await a.get("/api/v1/digest")).body.scheduler).toBe("off");
  });
});
