import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { ulid } from "@quarterstack/core";
import type { Db } from "@quarterstack/db";
import { agent, readyApp } from "./helpers";

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function setup() {
  const r = await readyApp("open");
  app = r.app;
  const me = agent(r.app);
  await me.register("ana@example.org");
  await me.patch("/api/v1/me", { timezone: "UTC" });
  const project = (await me.post("/api/v1/projects", { name: "Site" })).body.id as string;
  return { app: r.app, db: r.db, me, project };
}

async function seedGitHub(db: Db, project: string) {
  const owner = (await db.kysely.selectFrom("users").select("id").executeTakeFirstOrThrow()).id;
  const now = db.ts(new Date());
  const connection = ulid();
  const repo = ulid();
  await db.kysely.insertInto("github_connections").values({ id: connection, user_id: owner, github_user_id: "1", login: "Ana", scopes: "", token_ciphertext: "x", token_nonce: "x", key_version: 1, expires_at: null, created_at: now, updated_at: now } as never).execute();
  await db.kysely.insertInto("github_repositories").values({ id: repo, owner_id: owner, connection_id: connection, github_id: "9", full_name: "ana/site", owner_login: "ana", name: "site", is_private: 0, archived: 0, default_branch: "main", project_id: project, created_at: now, synced_at: now, sync_error: null } as never).execute();
  const pull = (number: number, extra: object) => ({ id: ulid(), repository_id: repo, number, title: `PR ${number}`, author: "bo", state: "open", draft: 0, head_ref: "f", base_ref: "main", head_sha: "a", url: `https://github.com/ana/site/pull/${number}`, assignees: "[]", requested_reviewers: "[]", labels: "[]", created_at: now, updated_at: now, closed_at: null, merged_at: null, ...extra });
  await db.kysely.insertInto("github_pull_requests").values([
    pull(1, { requested_reviewers: '["ana"]' }),
    pull(2, { requested_reviewers: '["ana"]', draft: 1 }),
    pull(3, { requested_reviewers: '["someone"]' }),
    pull(4, { requested_reviewers: '["ana"]', state: "merged" }),
  ]).execute();
}

describe("overview", () => {
  it("counts what is due and lists it, most overdue first", async () => {
    const { me, project } = await setup();
    for (const [title, dueDate] of [["today", day(0)], ["old", day(-3)], ["later", day(5)], ["whenever", null]] as const) {
      await me.post("/api/v1/tasks", { projectId: project, title, dueDate });
    }
    const r = await me.get("/api/v1/dashboard");
    expect(r.status).toBe(200);
    expect(r.body.counts).toEqual({ open: 4, dueToday: 1, overdue: 1, reviews: 0, openPulls: 0 });
    expect(r.body.tasks.map((t: { title: string }) => t.title)).toEqual(["old", "today"]);
    expect(r.body.tasks[0].projectName).toBe("Site");
    expect(r.body.sync).toBeNull();
    expect(r.body.cloudAccounts).toBe(0);
    expect(r.body.activity).toHaveLength(4);
  });

  it("shows only pull requests that wait for this person", async () => {
    const { db, me, project } = await setup();
    await seedGitHub(db, project);
    const r = await me.get("/api/v1/dashboard");
    expect(r.body.counts).toMatchObject({ reviews: 1, openPulls: 3 });
    expect(r.body.reviews.map((p: { number: number }) => p.number)).toEqual([1]);
    expect(r.body.sync).toMatchObject({ repositories: 1, failed: 0 });
  });

  it("filters the timeline by source and project", async () => {
    const { db, me, project } = await setup();
    await seedGitHub(db, project);
    const other = (await me.post("/api/v1/projects", { name: "Other" })).body.id as string;
    await me.post("/api/v1/tasks", { projectId: other, title: "elsewhere" });
    await me.post("/api/v1/notes", { title: "Scopes", body: "x" });
    const sources = async (query: string) => [...new Set(((await me.get(`/api/v1/dashboard?${query}`)).body.activity as { source: string }[]).map((a) => a.source))].sort();
    expect(await sources("")).toEqual(["github", "note", "task"]);
    expect(await sources("source=note")).toEqual(["note"]);
    expect(await sources(`project=${project}`)).toEqual(["github"]);
    expect(await sources(`project=${other}`)).toEqual(["task"]);
    expect((await me.get("/api/v1/dashboard?source=nope")).status).toBe(422);
  });

  it("never shows another person's things", async () => {
    const { app, me, project } = await setup();
    await me.post("/api/v1/tasks", { projectId: project, title: "mine", dueDate: day(0) });
    const bob = agent(app);
    await bob.register("bob@example.org");
    const r = await bob.get(`/api/v1/dashboard?project=${project}`);
    expect(r.body.counts.open).toBe(0);
    expect(r.body.activity).toEqual([]);
  });
});
