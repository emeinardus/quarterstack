import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Migrator, sql, type Migration } from "kysely";
import { BookmarkService, InboxService, NoteService, TaskService, ulid, type User, type UserId } from "@quarterstack/core";
import { createDb, migrateToLatest, SqlBookmarkRepository, SqlInboxRepository, SqlNoteRepository, SqlProjectRepository, SqlSearchIndex, SqlTaskRepository, SqlUserRepository, type Db } from "../src";
import { init } from "../src/migrations/0001_init";
import { areas } from "../src/migrations/0002_areas";
import { identities } from "../src/migrations/0003_identities";
import { notesSearch } from "../src/migrations/0004_notes_search";
import { github } from "../src/migrations/0005_github";
import { githubData } from "../src/migrations/0006_github_data";
import { githubWebhooks } from "../src/migrations/0007_github_webhooks";
import { notifications } from "../src/migrations/0008_notifications";
import { digest } from "../src/migrations/0009_digest";
import { knowledge } from "../src/migrations/0010_knowledge";

const dialects: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) dialects.push(["postgres", process.env.TEST_POSTGRES_URL]);

describe("migration 0010 keeps existing notes", () => {
  it("gives them title keys, links and tags", async () => {
    const db = createDb("sqlite::memory:");
    const before: Record<string, Migration> = {
      "0001_init": init(db.dialect), "0002_areas": areas(db.dialect), "0003_identities": identities(db.dialect), "0004_notes_search": notesSearch(db.dialect),
      "0005_github": github(db.dialect), "0006_github_data": githubData(db.dialect), "0007_github_webhooks": githubWebhooks(db.dialect), "0008_notifications": notifications(db.dialect), "0009_digest": digest(db.dialect),
    };
    const upTo = async (all: Record<string, Migration>) => {
      const r = await new Migrator({ db: db.kysely, provider: { getMigrations: async () => all } }).migrateToLatest();
      if (r.error) throw r.error;
    };
    await upTo(before);
    const u = ulid();
    const now = new Date().toISOString();
    await sql`insert into users (id, email, name, role, password_hash, timezone, created_at, updated_at) values (${u}, 'a@example.org', 'A', 'admin', 'x', 'UTC', ${now}, ${now})`.execute(db.kysely);
    await sql`insert into notes (id, owner_id, title, body, created_at, updated_at) values ('N1', ${u}, 'Ältere Notiz', 'Siehe [[Roadmap]] #alt', ${now}, ${now})`.execute(db.kysely);
    await upTo({ ...before, "0010_knowledge": knowledge(db.dialect) });
    const repo = new SqlNoteRepository(db);
    const owner = u as UserId;
    expect((await repo.findByTitleKey(owner, "ältere notiz"))?.tags).toEqual(["alt"]);
    expect(await repo.linksFrom(owner, "N1" as never)).toEqual([{ title: "Roadmap", key: "roadmap" }]);
    expect((await repo.linksTo(owner, "roadmap", 10)).map((n) => n.id)).toEqual(["N1"]);
    await db.close();
  });
});

describe.each(dialects)("knowledge on %s", (_n, url) => {
  let db: Db;
  let a: UserId;
  let b: UserId;
  let notes: NoteService;
  let inbox: InboxService;
  let bookmarks: BookmarkService;
  let t = Date.now();
  const clock = { now: () => new Date((t += 2)) }; // every call a later millisecond, so ids sort in creation order

  async function user(name: string): Promise<UserId> {
    const u: User = { id: ulid() as UserId, email: `${name}-${ulid()}@example.org`, name, role: "admin", passwordHash: "x", timezone: "UTC", createdAt: new Date(), updatedAt: new Date() };
    await new SqlUserRepository(db).save(u);
    return u.id;
  }

  beforeAll(async () => {
    db = createDb(url);
    await migrateToLatest(db);
    a = await user("ana");
    b = await user("bo");
    const index = new SqlSearchIndex(db);
    const projects = new SqlProjectRepository(db);
    notes = new NoteService(new SqlNoteRepository(db), projects, clock, index);
    bookmarks = new BookmarkService(new SqlBookmarkRepository(db), clock, null, index);
    inbox = new InboxService(new SqlInboxRepository(db), notes, new TaskService(new SqlTaskRepository(db), projects, clock, index), bookmarks, clock, index);
  });
  afterAll(async () => db.close());

  it("stores links and tags, replaces them on edit and drops them with the note", async () => {
    const n = await notes.create(a, { title: "Käse-Plan", body: "[[Zielnotiz]] #Eins #zwei" });
    expect((await notes.get(a, n.id)).tags).toEqual(["eins", "zwei"]);
    expect((await notes.links(a, n.id)).outgoing).toEqual([{ title: "Zielnotiz", noteId: null }]);
    const target = await notes.create(a, { title: "ZIELNOTIZ" });
    expect((await notes.links(a, target.id)).backlinks.map((x) => x.id)).toEqual([n.id]);
    await notes.update(a, n.id, { body: "#drei" });
    expect((await notes.links(a, target.id)).backlinks).toEqual([]);
    expect((await notes.tags(a)).map((t) => t.tag)).toContain("drei");
    expect((await notes.tags(a)).map((t) => t.tag)).not.toContain("eins");
    await notes.delete(a, n.id);
    expect((await notes.tags(a)).map((t) => t.tag)).not.toContain("drei");
    expect((await notes.tags(b))).toEqual([]);
  });

  it("finds title keys with umlauts and keeps one daily note per day", async () => {
    await notes.create(a, { title: "Über Äpfel" });
    expect((await notes.findByTitle(a, "ÜBER   äpfel")).title).toBe("Über Äpfel");
    const d1 = await notes.daily(a, "2026-12-21");
    const d2 = await notes.daily(a, "2026-12-21");
    expect(d2.id).toBe(d1.id);
    expect((await notes.daily(b, "2026-12-21")).id).not.toBe(d1.id);
    expect((await notes.list(a, { daily: "only" })).items.map((x) => x.id)).toEqual([d1.id]);
    expect((await notes.list(a, { daily: "exclude" })).items.every((x) => x.dailyDate === null)).toBe(true);
  });

  it("keeps the inbox per person and in order", async () => {
    const i1 = await inbox.capture(a, { text: "one" });
    const i2 = await inbox.capture(a, { text: "two" });
    await inbox.capture(b, { text: "other" });
    expect((await inbox.list(a)).items.map((x) => x.id)).toEqual([i2.id, i1.id]);
    await inbox.archive(a, i1.id);
    expect((await inbox.list(a)).open).toBe(1);
    expect((await inbox.list(a, false)).items.map((x) => x.handledAs)).toEqual(["archived"]);
    await expect(inbox.archive(a, i1.id)).rejects.toThrow("already sorted");
    await expect(inbox.archive(b, i2.id)).rejects.toThrow("not found");
  });

  it("saves one bookmark per address and person", async () => {
    await bookmarks.create(a, { url: "https://example.org/a", title: "A" });
    await expect(bookmarks.create(a, { url: "https://example.org/a" })).rejects.toThrow("already saved");
    await bookmarks.create(b, { url: "https://example.org/a", title: "A" });
    expect((await bookmarks.list(a)).items).toHaveLength(1);
  });
});
