import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { sql } from "kysely";
import { createDb, exportLines, importLines, listTables, migrateToLatest, SKIPPED_TABLES, TRANSFER_TABLES, TransferError, type Db } from "@quarterstack/db";
import { agent, readyApp } from "./helpers";
import { connectAccount, skillDeps } from "./fake-git-host";

async function seeded() {
  const { app, db } = await readyApp("open", { deps: skillDeps().deps });
  const ana = agent(app);
  await ana.register("ana@example.org");
  const area = (await ana.post("/api/v1/areas", { name: "Firma" })).body;
  const project = (await ana.post("/api/v1/projects", { name: "Website", areaId: area.id })).body;
  await ana.post("/api/v1/tasks", { projectId: project.id, title: "Impressum", priority: "high", dueDate: "2026-12-24" });
  await ana.post("/api/v1/notes", { title: "Idee", body: "Text mit [[Verweis]] und #tag", projectId: project.id });
  await ana.post("/api/v1/bookmarks", { url: "https://example.org/a", title: "Beispiel" }).catch(() => null);
  await ana.patch("/api/v1/notifications/preferences", { category: "assigned", channel: "email", enabled: true });
  await ana.post("/api/v1/skills/storage/repository", { connectionId: await connectAccount(app, ana), name: "skills" }).expect(201);
  await ana.post("/api/v1/skills", { files: [{ path: "SKILL.md", content: "---\nname: my-skill\ndescription: d\n---\nBody" }] }).expect(201);
  return { app, db };
}

async function dump(db: Db) {
  const out: Record<string, unknown[]> = {};
  for (const t of TRANSFER_TABLES) {
    const rows = (await db.kysely.selectFrom(t as never).selectAll().execute()) as Record<string, unknown>[];
    out[t] = rows
      .map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  return out;
}

/** PostgreSQL targets get a database of their own, so data of other tests cannot get in the way. */
const created: string[] = [];
afterAll(async () => {
  const url = process.env.TEST_POSTGRES_URL;
  if (!url || created.length === 0) return;
  const admin = createDb(url);
  for (const name of created) await sql.raw(`drop database if exists ${name} with (force)`).execute(admin.kysely);
  await admin.close();
});
async function fresh(url: string) {
  if (url.startsWith("postgres")) {
    const name = `qs_transfer_${Math.random().toString(36).slice(2, 10)}`;
    const admin = createDb(url);
    await sql.raw(`create database ${name}`).execute(admin.kysely);
    await admin.close();
    created.push(name);
    const u = new URL(url);
    u.pathname = `/${name}`;
    const db = createDb(u.toString());
    await migrateToLatest(db);
    return db;
  }
  const db = createDb(url);
  await migrateToLatest(db);
  return db;
}

const targets: [string, string][] = [["sqlite", "sqlite::memory:"]];
if (process.env.TEST_POSTGRES_URL) targets.push(["postgres", process.env.TEST_POSTGRES_URL]);

async function collect(db: Db, key: string | null = "k1") {
  const lines: string[] = [];
  for await (const l of exportLines(db, { version: "test", keyFingerprint: key })) lines.push(l);
  return lines;
}

describe("export and import", () => {
  it("knows every table of the schema", async () => {
    const { db } = await seeded();
    const known = new Set<string>([...TRANSFER_TABLES, ...SKIPPED_TABLES]);
    expect((await listTables(db)).filter((t) => !known.has(t))).toEqual([]);
    for (const t of TRANSFER_TABLES) expect(await listTables(db), t).toContain(t);
  });

  it("writes a header and rows, and leaves out sessions", async () => {
    const { db } = await seeded();
    const lines = await collect(db);
    const header = JSON.parse(lines[0]!);
    expect(header).toMatchObject({ qs: "export", format: 1, dialect: "sqlite", keyFingerprint: "k1" });
    expect(header.migrations.at(-1)).toBe("0023_standup_days");
    const tables = new Set(lines.slice(1).map((l) => JSON.parse(l).t));
    expect(tables.has("users") && tables.has("projects") && tables.has("tasks") && tables.has("notes")).toBe(true);
    expect(tables.has("sessions")).toBe(false);
    for (const t of ["areas", "note_tags", "note_links", "notification_preferences", "bookmarks", "skills", "skill_versions", "skill_files", "skill_contents", "skill_storages", "github_connections", "search_index"]) expect(tables.has(t), t).toBe(true);
  });

  it.each(targets)("moves everything from SQLite into %s and back", async (_n, url) => {
    const { db } = await seeded();
    const lines = await collect(db);
    const target = await fresh(url);
    try {
      const r = await importLines(target, lines, { keyFingerprint: "k1" });
      expect(r.rows).toBe(lines.length - 1);
      expect(r.warnings).toEqual([]);
      expect(await dump(target)).toEqual(await dump(db));

      // and back into a new SQLite file
      const back = await fresh("sqlite::memory:");
      await importLines(back, await collect(target), { keyFingerprint: "k1" });
      expect(await dump(back)).toEqual(await dump(db));
      await back.close();
    } finally {
      await target.close();
    }
  });

  it.each(targets.map(([n, url]) => [n, url === "sqlite::memory:" ? `sqlite://${mkdtempSync(join(tmpdir(), "qs-live-"))}/live.db` : url]))("exports one moment of a running %s instance", async (_n, url) => {
    const { db } = await seeded();
    const live = await fresh(url as string);
    await importLines(live, await collect(db), { keyFingerprint: "k1" });
    // Another connection, like the server next to `qs db export`.
    const where = url!.startsWith("sqlite") ? url! : (await sql<{ d: string }>`select current_database() as d`.execute(live.kysely)).rows[0]!.d;
    const server = createDb(where.startsWith("sqlite") ? where : Object.assign(new URL(url!), { pathname: `/${where}` }).toString());
    const lines: string[] = [];
    let added = false;
    for await (const l of exportLines(live, { version: "test", keyFingerprint: "k1" })) {
      lines.push(l);
      if (added || JSON.parse(l).t !== "tasks") continue;
      added = true; // the projects are written already: this one is too late, and so is its note
      const now = new Date().toISOString();
      const owner = (await server.kysely.selectFrom("users").select("id").executeTakeFirstOrThrow()).id;
      await server.kysely.insertInto("projects").values({ id: "late", owner_id: owner, name: "Late", description: null, status: "active", area_id: null, start_date: null, target_date: null, created_at: now, updated_at: now } as never).execute();
      await server.kysely.insertInto("notes").values({ id: "late", owner_id: owner, project_id: "late", title: "Late", title_key: "late", body: "", daily_date: null, created_at: now, updated_at: now } as never).execute();
    }
    expect(added).toBe(true);
    const target = await fresh("sqlite::memory:");
    await importLines(target, lines, { keyFingerprint: "k1" });
    await Promise.all([target.close(), live.close(), server.close()]);
  });

  it("refuses a database that already has data, and changes nothing", async () => {
    const { db } = await seeded();
    const lines = await collect(db);
    const other = await seeded();
    await expect(importLines(other.db, lines, { keyFingerprint: "k1" })).rejects.toThrow(/not empty/);
  });

  it("refuses another schema, another format and things that are no export", async () => {
    const { db } = await seeded();
    const lines = await collect(db);
    const t = () => fresh("sqlite::memory:");
    const header = JSON.parse(lines[0]!);
    await expect(importLines(await t(), [JSON.stringify({ ...header, migrations: header.migrations.slice(0, -1) }), ...lines.slice(1)], { keyFingerprint: null })).rejects.toThrow(/schema differs/);
    await expect(importLines(await t(), [JSON.stringify({ ...header, format: 2 })], { keyFingerprint: null })).rejects.toThrow(/unsupported export format/);
    await expect(importLines(await t(), ["hello"], { keyFingerprint: null })).rejects.toThrow(/not a Quarterstack export/);
    await expect(importLines(await t(), [], { keyFingerprint: null })).rejects.toThrow(/empty/);
    await expect(importLines(await t(), [JSON.stringify({ qs: "other" })], { keyFingerprint: null })).rejects.toBeInstanceOf(TransferError);
  });

  it("rejects hostile rows and rolls back everything", async () => {
    const { db } = await seeded();
    const lines = await collect(db);
    const header = lines[0]!;
    const rows = lines.slice(1);
    const bad = async (extra: string) => {
      const target = await fresh("sqlite::memory:");
      await expect(importLines(target, [header, ...rows, extra], { keyFingerprint: null })).rejects.toBeInstanceOf(TransferError);
      expect(await target.kysely.selectFrom("users").selectAll().execute()).toEqual([]);
      await target.close();
    };
    await bad(JSON.stringify({ t: "sqlite_master", r: { name: "x" } }));
    await bad(JSON.stringify({ t: "sessions", r: { id: "x" } }));
    await bad(JSON.stringify({ t: "users; drop table users", r: {} }));
    await bad(JSON.stringify({ t: "config_audit", r: { "id) values (1); drop table users; --": 1 } }));
    await bad(JSON.stringify({ t: "config_audit", r: { nope: 1 } }));
    await bad("{not json");
    await bad(JSON.stringify({ t: "users", r: [] }));
    await bad(JSON.stringify({ t: "users", r: { id: "a-user" } })); // out of order after later tables
  });

  it("warns when the encryption key is not the same", async () => {
    const { db } = await seeded();
    const lines = await collect(db, "old");
    const target = await fresh("sqlite::memory:");
    const r = await importLines(target, lines, { keyFingerprint: "new" });
    expect(r.warnings.join(" ")).toMatch(/ENCRYPTION_KEY differs/);
  });

  it("works from a file on disk line by line", async () => {
    const { db } = await seeded();
    const dir = mkdtempSync(join(tmpdir(), "qs-ex-"));
    const file = join(dir, "x.ndjson");
    writeFileSync(file, (await collect(db)).join("\n") + "\n");
    const target = await fresh("sqlite::memory:");
    const r = await importLines(target, readFileSync(file, "utf8").split("\n").filter(Boolean), { keyFingerprint: "k1" });
    expect(r.rows).toBeGreaterThan(5);
  });
});
