import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import type { Db } from "@quarterstack/db";
import { agent, readyApp } from "./helpers";

describe("tasks, notes and search API", () => {
  let app: INestApplication;
  let db: Db;
  beforeAll(async () => ({ app, db } = await readyApp("open")));
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("requires sign-in and a CSRF token", async () => {
    const anon = agent(app);
    await anon.get("/api/v1/tasks").expect(401);
    await anon.get("/api/v1/notes").expect(401);
    await anon.get("/api/v1/search?q=x").expect(401);
    const u = agent(app);
    await u.register("csrf@example.org");
    const p = await u.post("/api/v1/projects", { name: "P" }).expect(201);
    await u.post("/api/v1/tasks", { projectId: p.body.id, title: "t" }, false).expect(403);
    await u.post("/api/v1/notes", { title: "n" }, false).expect(403);
  });

  it("manages tasks with filters and per-person privacy", async () => {
    const alice = agent(app);
    const bob = agent(app);
    await alice.register("alice-t@example.org");
    await bob.register("bob-t@example.org");
    const p = (await alice.post("/api/v1/projects", { name: "Website" }).expect(201)).body;

    const t1 = (await alice.post("/api/v1/tasks", { projectId: p.id, title: "Impressum", priority: "high", dueDate: "2026-12-24" }).expect(201)).body;
    const t2 = (await alice.post("/api/v1/tasks", { projectId: p.id, title: "Logo" }).expect(201)).body;
    expect(t2).toMatchObject({ status: "open", priority: "medium", dueDate: null });

    const q = async (qs: string) => (await alice.get(`/api/v1/tasks?${qs}`).expect(200)).body.items.map((t: { id: string }) => t.id);
    expect(await q(`project=${p.id}`)).toEqual([t2.id, t1.id]);
    expect(await q("priority=high")).toEqual([t1.id]);
    expect(await q("due_before=2026-12-31")).toEqual([t1.id]);
    expect(await q("status=done")).toEqual([]);
    expect(await q("status=nonsense")).toEqual([t2.id, t1.id]); // unknown values are ignored, not an error

    expect((await alice.patch(`/api/v1/tasks/${t1.id}`, { status: "done" }).expect(200)).body.status).toBe("done");
    expect(await q("status=open,in_progress")).toEqual([t2.id]);

    await bob.get(`/api/v1/tasks/${t1.id}`).expect(404);
    await bob.patch(`/api/v1/tasks/${t1.id}`, { title: "hijack" }).expect(404);
    await bob.del(`/api/v1/tasks/${t1.id}`).expect(404);
    await bob.post("/api/v1/tasks", { projectId: p.id, title: "foreign project" }).expect(404);
    expect((await bob.get("/api/v1/tasks").expect(200)).body.items).toEqual([]);

    const bad = await alice.post("/api/v1/tasks", { projectId: p.id, title: "", dueDate: "2026-02-30" }).expect(422);
    expect(bad.headers["content-type"]).toContain("application/problem+json");
    await alice.post("/api/v1/tasks", { title: "no project" }).expect(422);

    await alice.del(`/api/v1/tasks/${t2.id}`).expect(204);
    await alice.get(`/api/v1/tasks/${t2.id}`).expect(404);
  });

  it("moves a task to another project of the same person only", async () => {
    const alice = agent(app);
    const bob = agent(app);
    await alice.register("alice-m@example.org");
    await bob.register("bob-m@example.org");
    const p1 = (await alice.post("/api/v1/projects", { name: "A" }).expect(201)).body;
    const p2 = (await alice.post("/api/v1/projects", { name: "B" }).expect(201)).body;
    const other = (await bob.post("/api/v1/projects", { name: "Bobs" }).expect(201)).body;
    const t = (await alice.post("/api/v1/tasks", { projectId: p1.id, title: "move me" }).expect(201)).body;
    expect((await alice.patch(`/api/v1/tasks/${t.id}`, { projectId: p2.id }).expect(200)).body.projectId).toBe(p2.id);
    await alice.patch(`/api/v1/tasks/${t.id}`, { projectId: other.id }).expect(404);
  });

  it("manages Markdown notes", async () => {
    const alice = agent(app);
    const bob = agent(app);
    await alice.register("alice-n@example.org");
    await bob.register("bob-n@example.org");
    const p = (await alice.post("/api/v1/projects", { name: "Doku" }).expect(201)).body;
    const n = (await alice.post("/api/v1/notes", { title: "Entscheidung", body: "# Plan\n\n- **erst** Auth", projectId: p.id }).expect(201)).body;
    const loose = (await alice.post("/api/v1/notes", { title: "Ohne Projekt" }).expect(201)).body;
    expect(loose).toMatchObject({ body: "", projectId: null });

    expect((await alice.get(`/api/v1/notes?project=${p.id}`).expect(200)).body.items.map((x: { id: string }) => x.id)).toEqual([n.id]);
    expect((await alice.patch(`/api/v1/notes/${n.id}`, { body: "neu" }).expect(200)).body.body).toBe("neu");
    await bob.get(`/api/v1/notes/${n.id}`).expect(404);
    await bob.post("/api/v1/notes", { title: "x", projectId: p.id }).expect(404);
    await alice.post("/api/v1/notes", { title: "" }).expect(422);

    // deleting the project keeps the note
    await alice.del(`/api/v1/projects/${p.id}`).expect(204);
    expect((await alice.get(`/api/v1/notes/${n.id}`).expect(200)).body.projectId).toBeNull();
    await alice.del(`/api/v1/notes/${n.id}`).expect(204);
    await alice.get(`/api/v1/notes/${n.id}`).expect(404);
  });

  it("searches across projects, tasks and notes of the signed-in person only", async () => {
    const alice = agent(app);
    const bob = agent(app);
    await alice.register("alice-s@example.org");
    await bob.register("bob-s@example.org");
    const p = (await alice.post("/api/v1/projects", { name: "Gartenhaus" }).expect(201)).body;
    const t = (await alice.post("/api/v1/tasks", { projectId: p.id, title: "Fundament prüfen", description: "Beton bestellen" }).expect(201)).body;
    const n = (await alice.post("/api/v1/notes", { title: "Angebot Beton", body: "Preis pro Kubikmeter" }).expect(201)).body;

    const all = (await alice.get("/api/v1/search?q=beton").expect(200)).body.items;
    expect(all.map((h: { id: string }) => h.id).sort()).toEqual([n.id, t.id].sort());
    expect(all.find((h: { id: string }) => h.id === n.id)).toMatchObject({ kind: "note", title: "Angebot Beton" });
    expect((await alice.get("/api/v1/search?q=beton&kind=task").expect(200)).body.items.map((h: { id: string }) => h.id)).toEqual([t.id]);
    expect((await alice.get("/api/v1/search?q=gartenhaus").expect(200)).body.items[0]).toMatchObject({ kind: "project", id: p.id });
    expect((await alice.get("/api/v1/search").expect(200)).body.items).toEqual([]);
    expect((await bob.get("/api/v1/search?q=beton").expect(200)).body.items).toEqual([]);
    await alice.get(`/api/v1/search?q=${"x".repeat(201)}`).expect(422);
  });
});
