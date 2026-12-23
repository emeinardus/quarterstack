import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NoteService, ProjectService, SearchService, TaskService, searchTerms, snippet, ulid, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlNoteRepository, SqlProjectRepository, SqlSearchIndex, SqlTaskRepository, SqlUserRepository, type Db, SqlAreaRepository } from "../src";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

describe("search helpers", () => {
  it("splits queries into unique lower-case terms", () => {
    expect(searchTerms("  Über  ÜBER  Müller ")).toEqual(["über", "müller"]);
    expect(searchTerms("a ".repeat(20)).length).toBe(1);
    expect(searchTerms("x".repeat(65))).toEqual([]);
  });
  it("cuts a snippet around the first match", () => {
    const body = `${"lorem ipsum ".repeat(30)}needle ${"dolor sit ".repeat(30)}`;
    const s = snippet(body, ["needle"]);
    expect(s).toContain("needle");
    expect(s.length).toBeLessThan(160);
    expect(s.startsWith("…")).toBe(true);
  });
});

describe.each(dialects)("tasks, notes and search on %s", (_name, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  // Every call is a later millisecond, so ids (which sort by time) come out in creation order.
  let tick = Date.now();
  const clock = { now: () => new Date((tick += 2)) };
  let projects: ProjectService;
  let tasks: TaskService;
  let notes: NoteService;
  let search: SearchService;

  async function user(): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `tn-${ulid()}@example.org`, name: "x", role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    a = await user();
    b = await user();
    const index = new SqlSearchIndex(db);
    const projectRepo = new SqlProjectRepository(db);
    projects = new ProjectService(projectRepo, clock, new SqlAreaRepository(db), index);
    tasks = new TaskService(new SqlTaskRepository(db), projectRepo, clock, index);
    notes = new NoteService(new SqlNoteRepository(db), projectRepo, clock, index);
    search = new SearchService(index);
  });
  afterAll(async () => db.close());

  it("creates, filters, updates and deletes tasks", async () => {
    const p = await projects.create(a, { name: "Website" });
    const t1 = await tasks.create(a, { projectId: p.id, title: "Impressum ergänzen", priority: "high", dueDate: "2026-12-24" });
    const t2 = await tasks.create(a, { projectId: p.id, title: "Logo tauschen", dueDate: "2027-01-10" });
    expect(t1).toMatchObject({ status: "open", priority: "high" });

    expect((await tasks.list(a, { projectId: p.id })).items.map((t) => t.id)).toEqual([t2.id, t1.id]);
    expect((await tasks.list(a, { projectId: p.id, priority: ["high"] })).items.map((t) => t.id)).toEqual([t1.id]);
    expect((await tasks.list(a, { projectId: p.id, dueBefore: "2026-12-31" })).items.map((t) => t.id)).toEqual([t1.id]);

    const done = await tasks.update(a, t1.id, { status: "done" });
    expect(done.status).toBe("done");
    expect((await tasks.list(a, { projectId: p.id, status: ["open", "in_progress"] })).items.map((t) => t.id)).toEqual([t2.id]);

    const page1 = await tasks.list(a, { projectId: p.id }, 1);
    expect(page1.nextCursor).toBe(t2.id);
    expect((await tasks.list(a, { projectId: p.id }, 1, page1.nextCursor)).items[0]!.id).toBe(t1.id);

    await tasks.delete(a, t2.id);
    await expect(tasks.get(a, t2.id)).rejects.toThrow("not found");
  });

  it("validates input", async () => {
    const p = await projects.create(a, { name: "Validierung" });
    await expect(tasks.create(a, { projectId: p.id, title: "  " })).rejects.toThrow("title is required");
    await expect(tasks.create(a, { projectId: p.id, title: "x".repeat(201) })).rejects.toThrow("at most 200");
    await expect(tasks.create(a, { projectId: p.id, title: "x", dueDate: "2026-02-30" })).rejects.toThrow("valid date");
    await expect(tasks.create(a, { projectId: p.id, title: "x", status: "weird" as never })).rejects.toThrow("unknown status");
    await expect(notes.create(a, { title: "n", body: "x".repeat(200_001) })).rejects.toThrow("at most 200000");
  });

  it("keeps everything private per person", async () => {
    const p = await projects.create(a, { name: "Privat" });
    const t = await tasks.create(a, { projectId: p.id, title: "Geheimnummer" });
    const n = await notes.create(a, { title: "Geheimnotiz", body: "streng" });
    await expect(tasks.create(b, { projectId: p.id, title: "fremd" })).rejects.toThrow("project not found");
    await expect(tasks.get(b, t.id)).rejects.toThrow("not found");
    await expect(notes.get(b, n.id)).rejects.toThrow("not found");
    await expect(notes.create(b, { title: "x", projectId: p.id })).rejects.toThrow("project not found");
    expect(await search.search(b, "geheim")).toEqual([]);
    expect((await search.search(a, "geheim")).map((h) => h.id).sort()).toEqual([t.id, n.id].sort());
  });

  it("searches projects, tasks and notes, also with umlauts", async () => {
    const p = await projects.create(a, { name: "Küchenumbau", description: "Angebot der Schreinerei" });
    const t = await tasks.create(a, { projectId: p.id, title: "Aufmaß nehmen", description: "Wand hinter dem Herd" });
    const n = await notes.create(a, { title: "Schreinerei Müller", body: "# Kontakt\n\nTelefon im **Büro** erfragen", projectId: p.id });

    const hits = await search.search(a, "KÜCHEN");
    expect(hits).toEqual([{ kind: "project", id: p.id, title: "Küchenumbau", snippet: "Angebot der Schreinerei" }]);

    expect((await search.search(a, "schreinerei")).map((h) => h.kind).sort()).toEqual(["note", "project"]);
    expect((await search.search(a, "schreinerei müller")).map((h) => h.id)).toEqual([n.id]);
    expect((await search.search(a, "büro erfragen", { kinds: ["note"] }))[0]!.snippet).toContain("Büro");
    expect((await search.search(a, "herd", { kinds: ["task"] }))[0]!.id).toBe(t.id);
    expect(await search.search(a, "nichtvorhanden")).toEqual([]);
    expect(await search.search(a, "   ")).toEqual([]);
    // wildcard characters are literal
    expect(await search.search(a, "%")).toEqual([]);
    expect(await search.search(a, "_")).toEqual([]);
  });

  it("ranks title matches first and follows edits and deletes", async () => {
    const p = await projects.create(a, { name: "Ranking" });
    const inBody = await notes.create(a, { title: "Allgemeines", body: "Zebrastreifen erwähnt" });
    const inTitle = await notes.create(a, { title: "Zebrastreifen", body: "nichts weiter" });
    expect((await search.search(a, "zebrastreifen")).map((h) => h.id)).toEqual([inTitle.id, inBody.id]);

    await notes.update(a, inTitle.id, { title: "Giraffe" });
    expect((await search.search(a, "zebrastreifen")).map((h) => h.id)).toEqual([inBody.id]);
    await notes.delete(a, inBody.id);
    expect(await search.search(a, "zebrastreifen")).toEqual([]);
    await projects.delete(a, p.id);
  });

  it("deleting a project removes its tasks from search but keeps its notes", async () => {
    const p = await projects.create(a, { name: "Wegwerf" });
    await tasks.create(a, { projectId: p.id, title: "Flüchtige Aufgabe" });
    const n = await notes.create(a, { title: "Flüchtige Notiz", projectId: p.id });
    expect((await search.search(a, "flüchtige")).length).toBe(2);
    await projects.delete(a, p.id);
    expect((await search.search(a, "flüchtige")).map((h) => h.id)).toEqual([n.id]);
    expect((await notes.get(a, n.id)).projectId).toBeNull();
    expect((await search.search(a, "wegwerf"))).toEqual([]);
  });
});
