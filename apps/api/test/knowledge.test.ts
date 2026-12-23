import { afterEach, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { configSchema, generateInstanceSecrets } from "@quarterstack/config";
import { createDb, migrateToLatest } from "@quarterstack/db";
import type { PageFetcher, PasswordHasher } from "@quarterstack/core";
import { createApp } from "../src/create-app";
import { createLogger } from "../src/logger";
import { agent } from "./helpers";

const hasher: PasswordHasher = { hash: async (p) => `plain:${p}`, verify: async (h, p) => h === `plain:${p}` };
let app: INestApplication | null = null;
afterEach(async () => {
  await app?.close();
});

const pages: Record<string, { title: string | null; description: string | null } | Error> = {
  "https://example.org/read": { title: "Reading list", description: "Good things to read" },
  "https://example.org/down": new Error("fetch: the page could not be reached"),
  "https://example.org/secret": new Error("ECONNREFUSED 10.0.0.5:8080 token=abc"),
};
const fetched: string[] = [];
const fetcher: PageFetcher = {
  fetchMetadata: async (url) => {
    fetched.push(url);
    const p = pages[url];
    if (!p) return { title: null, description: null };
    if (p instanceof Error) throw p;
    return p;
  },
};

async function person(email = "ana@example.org", pageFetcher: PageFetcher | null = fetcher) {
  const db = createDb("sqlite::memory:");
  await migrateToLatest(db);
  const config = configSchema.parse({ QS_PUBLIC_URL: "http://localhost:8080", DATABASE_URL: "sqlite::memory:", SIGNUP_MODE: "open", ...generateInstanceSecrets() });
  app = await createApp({ runtime: { mode: "ready", config, db, envFile: "none", webDir: null }, logger: createLogger("silent" as "info"), hasher, pageFetcher });
  await app.init();
  fetched.length = 0;
  const a = agent(app);
  await a.register(email);
  return a;
}
type A = Awaited<ReturnType<typeof person>>;
const note = async (a: A, title: string, body = "") => (await a.post("/api/v1/notes", { title, body }).expect(201)).body;

describe("note tags and links", () => {
  it("derives tags from the text, filters and counts them", async () => {
    const a = await person();
    const n1 = await note(a, "Plan", "Do #Backend and #ux work");
    await note(a, "Other", "More #backend\n```\n#code\n```");
    expect(n1.tags).toEqual(["backend", "ux"]);
    expect((await a.get("/api/v1/notes/tags").expect(200)).body.items).toEqual([{ tag: "backend", count: 2 }, { tag: "ux", count: 1 }]);
    const filtered = (await a.get("/api/v1/notes?tag=Backend").expect(200)).body.items;
    expect(filtered.map((n: { title: string }) => n.title).sort()).toEqual(["Other", "Plan"]);
    expect((await a.get("/api/v1/notes?tag=%23ux").expect(200)).body.items.map((n: { title: string }) => n.title)).toEqual(["Plan"]);
    await a.patch(`/api/v1/notes/${n1.id}`, { body: "no tags now" }).expect(200);
    expect((await a.get("/api/v1/notes/tags")).body.items).toEqual([{ tag: "backend", count: 1 }]);
  });

  it("shows where a note points and who points at it", async () => {
    const a = await person();
    const roadmap = await note(a, "Roadmap");
    const ideas = await note(a, "Ideas", "see [[roadmap]] and [[Missing]]");
    await note(a, "Weekly", "check [[Roadmap|the plan]]");
    const out = (await a.get(`/api/v1/notes/${ideas.id}/links`).expect(200)).body;
    expect(out.outgoing).toEqual([{ title: "Missing", noteId: null }, { title: "roadmap", noteId: roadmap.id }]);
    const back = (await a.get(`/api/v1/notes/${roadmap.id}/links`).expect(200)).body;
    expect(back.backlinks.map((b: { title: string }) => b.title)).toEqual(["Weekly", "Ideas"]);
    expect((await a.get("/api/v1/notes/by-title?title=ROADMAP").expect(200)).body.id).toBe(roadmap.id);
    await a.get("/api/v1/notes/by-title?title=Nope").expect(404);
  });

  it("points links at the new title when a note is renamed", async () => {
    const a = await person();
    const alt = await note(a, "Alt");
    const other = await note(a, "Other", "[[Alt]] and [[alt|shown]]\n`[[Alt]]`");
    await a.patch(`/api/v1/notes/${alt.id}`, { title: "Neu" }).expect(200);
    expect((await a.get(`/api/v1/notes/${other.id}`)).body.body).toBe("[[Neu]] and [[Neu|shown]]\n`[[Alt]]`");
    expect((await a.get(`/api/v1/notes/${alt.id}/links`)).body.backlinks.map((b: { id: string }) => b.id)).toEqual([other.id]);
  });

  it("leaves links alone when another note still has the old title", async () => {
    const a = await person();
    const first = await note(a, "Same");
    await note(a, "Same");
    const other = await note(a, "Other", "[[Same]]");
    await a.patch(`/api/v1/notes/${first.id}`, { title: "Different" }).expect(200);
    expect((await a.get(`/api/v1/notes/${other.id}`)).body.body).toBe("[[Same]]");
  });

  it("keeps people apart", async () => {
    const a = await person();
    await note(a, "Mine", "#private [[Shared]]");
    const b = agent(app!);
    await b.register("bo@example.org");
    await note(b, "Shared");
    expect((await b.get("/api/v1/notes/tags")).body.items).toEqual([]);
    expect((await b.get("/api/v1/notes?tag=private")).body.items).toEqual([]);
    const shared = (await b.get("/api/v1/notes/by-title?title=shared")).body;
    expect((await b.get(`/api/v1/notes/${shared.id}/links`)).body.backlinks).toEqual([]);
  });
});

describe("daily notes", () => {
  it("are made on first use, once per day, and stay out of the normal list", async () => {
    const a = await person();
    const d = (await a.get("/api/v1/notes/daily/2026-12-21").expect(200)).body;
    expect(d).toMatchObject({ title: "2026-12-21", dailyDate: "2026-12-21", body: "" });
    expect((await a.get("/api/v1/notes/daily/2026-12-21")).body.id).toBe(d.id);
    await a.patch(`/api/v1/notes/${d.id}`, { body: "Standup #daily" }).expect(200);
    await note(a, "Regular");
    expect((await a.get("/api/v1/notes?daily=exclude")).body.items.map((n: { title: string }) => n.title)).toEqual(["Regular"]);
    expect((await a.get("/api/v1/notes?daily=only")).body.items.map((n: { title: string }) => n.title)).toEqual(["2026-12-21"]);
    expect((await a.get("/api/v1/notes?tag=daily")).body.items).toHaveLength(1);
    await a.get("/api/v1/notes/daily/2026-02-30").expect(422);
    await a.get("/api/v1/notes/daily/today").expect(422);
    const other = await note(a, "Other", "[[2026-12-21]]");
    expect((await a.get(`/api/v1/notes/${d.id}/links`)).body.backlinks.map((b: { id: string }) => b.id)).toEqual([other.id]);
  });
});

describe("inbox", () => {
  it("captures, recognises links and lists what is open", async () => {
    const a = await person();
    const t = (await a.post("/api/v1/inbox", { text: "  Call the plumber  " }).expect(201)).body;
    expect(t).toMatchObject({ kind: "thought", text: "Call the plumber", url: null, handledAt: null });
    const l = (await a.post("/api/v1/inbox", { text: "https://example.org/read#top" }).expect(201)).body;
    expect(l).toMatchObject({ kind: "link", url: "https://example.org/read" });
    const s = (await a.post("/api/v1/inbox", { text: "const x = 1", kind: "snippet" }).expect(201)).body;
    expect(s.kind).toBe("snippet");
    const shared = (await a.post("/api/v1/inbox", { text: "Nice article", url: "https://example.org/down" }).expect(201)).body;
    expect(shared).toMatchObject({ kind: "link", url: "https://example.org/down", text: "Nice article" });
    const list = (await a.get("/api/v1/inbox").expect(200)).body;
    expect(list.open).toBe(4);
    expect(list.items.map((i: { id: string }) => i.id)).toEqual([shared.id, s.id, l.id, t.id]);
    await a.post("/api/v1/inbox", { text: "   " }).expect(422);
    await a.post("/api/v1/inbox", { text: "x", kind: "link" }).expect(422);
    await a.post("/api/v1/inbox", { text: "x", url: "javascript:alert(1)" }).expect(422);
    await a.post("/api/v1/inbox", { text: "x".repeat(10_001) }).expect(422);
  });

  it("turns entries into notes, tasks and bookmarks, once", async () => {
    const a = await person();
    const p = (await a.post("/api/v1/projects", { name: "Site" }).expect(201)).body;
    const t1 = (await a.post("/api/v1/inbox", { text: "# Idea for the site\nUse #design tokens" }).expect(201)).body;
    const n = (await a.post(`/api/v1/inbox/${t1.id}/note`, {}).expect(201)).body;
    expect(n).toMatchObject({ title: "Idea for the site", body: "# Idea for the site\nUse #design tokens", tags: ["design"] });
    await a.post(`/api/v1/inbox/${t1.id}/note`, {}).expect(422); // already sorted

    const t2 = (await a.post("/api/v1/inbox", { text: "Fix the footer\nlinks are broken" }).expect(201)).body;
    const task = (await a.post(`/api/v1/inbox/${t2.id}/task`, { projectId: p.id }).expect(201)).body;
    expect(task).toMatchObject({ title: "Fix the footer", description: "Fix the footer\nlinks are broken", projectId: p.id });
    const stray = (await a.post("/api/v1/inbox", { text: "x" })).body;
    await a.post(`/api/v1/inbox/${stray.id}/task`, { projectId: "nope" }).expect(404);

    const t3 = (await a.post("/api/v1/inbox", { text: "https://example.org/read" }).expect(201)).body;
    const b = (await a.post(`/api/v1/inbox/${t3.id}/bookmark`, {}).expect(201)).body;
    expect(b).toMatchObject({ url: "https://example.org/read", title: "Reading list" });
    const plain = (await a.post("/api/v1/inbox", { text: "no link here" })).body;
    await a.post(`/api/v1/inbox/${plain.id}/bookmark`, {}).expect(422);

    const t4 = (await a.post("/api/v1/inbox", { text: "Not needed" }).expect(201)).body;
    await a.post(`/api/v1/inbox/${t4.id}/archive`, {}).expect(204);
    const open = (await a.get("/api/v1/inbox")).body;
    expect(open.items.map((i: { id: string }) => i.id).sort()).toEqual([plain.id, stray.id].sort());
    const handled = (await a.get("/api/v1/inbox?handled=true")).body.items;
    expect(handled.map((i: { handledAs: string }) => i.handledAs).sort()).toEqual(["archived", "bookmark", "note", "task"]);
    expect(handled.find((i: { handledAs: string }) => i.handledAs === "note").targetId).toBe(n.id);
  });

  it("is searchable until sorted, and private", async () => {
    const a = await person();
    const i = (await a.post("/api/v1/inbox", { text: "remember the quokka" }).expect(201)).body;
    const find = async (client: A) => (await client.get("/api/v1/search?q=quokka&kind=inbox")).body.items;
    expect(await find(a)).toMatchObject([{ kind: "inbox", id: i.id }]);
    const b = agent(app!);
    await b.register("bo@example.org");
    expect(await find(b)).toEqual([]);
    await b.del(`/api/v1/inbox/${i.id}`).expect(404);
    await a.post(`/api/v1/inbox/${i.id}/archive`, {}).expect(204);
    expect(await find(a)).toEqual([]);
    await a.del(`/api/v1/inbox/${i.id}`).expect(204);
  });
});

describe("bookmarks", () => {
  it("read the page for title and description, but a person's own words win", async () => {
    const a = await person();
    const b = (await a.post("/api/v1/bookmarks", { url: "https://example.org/read#frag" }).expect(201)).body;
    expect(b).toMatchObject({ url: "https://example.org/read", title: "Reading list", description: "Good things to read", fetchError: null });
    expect(b.fetchedAt).toBeTruthy();
    const own = (await a.post("/api/v1/bookmarks", { url: "https://example.org/other", title: "Mine", description: "Own text" }).expect(201)).body;
    expect(own).toMatchObject({ title: "Mine", description: "Own text" });
    expect(fetched).toEqual(["https://example.org/read"]); // nothing to look up for the second one
    await a.post("/api/v1/bookmarks", { url: "https://example.org/read" }).expect(409);
  });

  it("are saved even when the page cannot be read, with a safe reason", async () => {
    const a = await person();
    const down = (await a.post("/api/v1/bookmarks", { url: "https://example.org/down" }).expect(201)).body;
    expect(down).toMatchObject({ title: "example.org", fetchedAt: null, fetchError: "the page could not be reached" });
    const secret = (await a.post("/api/v1/bookmarks", { url: "https://example.org/secret" }).expect(201)).body;
    expect(secret.fetchError).toBe("the page could not be read"); // internal details never reach the person
    expect(JSON.stringify(secret)).not.toContain("10.0.0.5");
  });

  it("check the address", async () => {
    const a = await person();
    for (const url of ["ftp://example.org/x", "javascript:alert(1)", "not a url", "https://user:pw@example.org/", "https://example.org/" + "a".repeat(2000), ""]) {
      await a.post("/api/v1/bookmarks", { url }).expect(422);
    }
  });

  it("can be edited, refreshed, searched and deleted", async () => {
    const a = await person();
    const b = (await a.post("/api/v1/bookmarks", { url: "https://example.org/down" }).expect(201)).body;
    expect((await a.patch(`/api/v1/bookmarks/${b.id}`, { title: "Renamed", description: "About penguins" }).expect(200)).body).toMatchObject({ title: "Renamed", description: "About penguins" });
    expect((await a.get("/api/v1/search?q=penguins&kind=bookmark")).body.items).toMatchObject([{ kind: "bookmark", id: b.id, title: "Renamed" }]);
    pages["https://example.org/down"] = { title: "Back again", description: null };
    try {
      expect((await a.post(`/api/v1/bookmarks/${b.id}/refresh`, {}).expect(200)).body).toMatchObject({ title: "Back again", fetchError: null });
    } finally {
      pages["https://example.org/down"] = new Error("fetch: the page could not be reached");
    }
    expect((await a.get("/api/v1/bookmarks")).body.items).toHaveLength(1);
    await a.del(`/api/v1/bookmarks/${b.id}`).expect(204);
    expect((await a.get("/api/v1/bookmarks")).body.items).toEqual([]);
    expect((await a.get("/api/v1/search?q=penguins&kind=bookmark")).body.items).toEqual([]);
  });

  it("keep people apart and need a sign-in", async () => {
    const a = await person();
    const b1 = (await a.post("/api/v1/bookmarks", { url: "https://example.org/read" }).expect(201)).body;
    const other = agent(app!);
    await other.register("bo@example.org");
    expect((await other.get("/api/v1/bookmarks")).body.items).toEqual([]);
    await other.del(`/api/v1/bookmarks/${b1.id}`).expect(404);
    await other.post("/api/v1/bookmarks", { url: "https://example.org/read" }).expect(201); // the same address is fine for someone else
    await request(app!.getHttpServer()).get("/api/v1/bookmarks").expect(401);
    await request(app!.getHttpServer()).get("/api/v1/inbox").expect(401);
  });

  it("work without reading pages when the instance does not fetch", async () => {
    const a = await person("ana@example.org", null);
    expect((await a.post("/api/v1/bookmarks", { url: "https://example.org/read" }).expect(201)).body).toMatchObject({ title: "example.org", fetchedAt: null, fetchError: null });
    const id = (await a.get("/api/v1/bookmarks")).body.items[0].id;
    await a.post(`/api/v1/bookmarks/${id}/refresh`, {}).expect(409);
  });
});
